// routes/reports.js
const express = require('express');
const { getDb } = require('../database');
const { authenticateToken } = require('../middleware/auth');
const PDFDocument = require('pdfkit');
const fs = require('fs');
const path = require('path');
const router = express.Router();

function calculateAge(dob) {
    const birthDate = new Date(dob);
    const today = new Date();
    let years = today.getFullYear() - birthDate.getFullYear();
    let months = today.getMonth() - birthDate.getMonth();
    if (months < 0) { years--; months += 12; }
    return { years, months };
}

router.get('/child/:childId', authenticateToken, async (req, res) => {
    const { childId } = req.params;
    const db = getDb();
    try {
        const childCheck = await db.query('SELECT * FROM children WHERE id = $1 AND user_id = $2', [childId, req.user.id]);
        if (childCheck.rows.length === 0) return res.status(404).json({ error: 'Child not found' });
        const child = childCheck.rows[0];
        
        const vaccines = await db.query(`
            SELECT cvs.*, v.vaccine_name, v.description, v.dose_number, v.type, v.painful_price, v.painless_price, v.brand,
                   vr.date_administered, vr.clinic_name, vr.doctor_name
            FROM child_vaccine_schedule cvs 
            JOIN vaccines v ON cvs.vaccine_id = v.id
            LEFT JOIN vaccination_records vr ON cvs.id = vr.child_schedule_id
            WHERE cvs.child_id = $1 
            ORDER BY cvs.scheduled_date ASC
        `, [childId]);
        
        const totalVaccines = vaccines.rows.length;
        const completedVaccines = vaccines.rows.filter(v => v.status === 'completed').length;
        const pendingVaccines = vaccines.rows.filter(v => v.status === 'pending').length;
        const overdueVaccines = vaccines.rows.filter(v => v.status === 'overdue').length;
        const progressPercent = totalVaccines > 0 ? Math.round((completedVaccines / totalVaccines) * 100) : 0;
        const age = calculateAge(child.date_of_birth);
        
        res.json({
            child: { ...child, age_years: age.years, age_months: age.months },
            statistics: { total: totalVaccines, completed: completedVaccines, pending: pendingVaccines, overdue: overdueVaccines, progress_percent: progressPercent },
            vaccines: vaccines.rows,
            generated_at: new Date().toISOString()
        });
    } catch (error) {
        console.error('Report error:', error);
        res.status(500).json({ error: 'Internal server error' });
    }
});

router.get('/child/:childId/pdf', authenticateToken, async (req, res) => {
    const { childId } = req.params;
    const db = getDb();
    try {
        const childCheck = await db.query('SELECT * FROM children WHERE id = $1 AND user_id = $2', [childId, req.user.id]);
        if (childCheck.rows.length === 0) return res.status(404).json({ error: 'Child not found' });
        const child = childCheck.rows[0];
        
        const vaccines = await db.query(`
            SELECT cvs.*, v.vaccine_name, v.dose_number, v.type, vr.date_administered
            FROM child_vaccine_schedule cvs 
            JOIN vaccines v ON cvs.vaccine_id = v.id
            LEFT JOIN vaccination_records vr ON cvs.id = vr.child_schedule_id
            WHERE cvs.child_id = $1 
            ORDER BY cvs.scheduled_date ASC
        `, [childId]);
        
        const age = calculateAge(child.date_of_birth);
        const completedCount = vaccines.rows.filter(v => v.status === 'completed').length;
        const totalCount = vaccines.rows.length;
        
        const doc = new PDFDocument({ margin: 50 });
        res.setHeader('Content-Type', 'application/pdf');
        res.setHeader('Content-Disposition', `attachment; filename=vaccination_report_${child.full_name.replace(/\s/g, '_')}.pdf`);
        doc.pipe(res);
        
        // Add child photo if exists
        if (child.photo_url) {
            const photoPath = path.join(__dirname, '..', child.photo_url);
            if (fs.existsSync(photoPath)) {
                doc.image(photoPath, 450, 50, { width: 80, height: 80 });
            }
        }
        
        doc.fontSize(24).fillColor('#2ecc71').text('VACCI TRACK', { align: 'center' });
        doc.fontSize(14).fillColor('#666').text('Vaccination Report Card', { align: 'center' });
        doc.moveDown();
        doc.strokeColor('#2ecc71').lineWidth(2).moveTo(50, doc.y).lineTo(550, doc.y).stroke();
        doc.moveDown();
        
        doc.fontSize(16).fillColor('#27ae60').text('Child Information');
        doc.fontSize(11).fillColor('#333');
        doc.text(`Name: ${child.full_name}`);
        doc.text(`DOB: ${new Date(child.date_of_birth).toLocaleDateString()}`);
        doc.text(`Age: ${age.years} years ${age.months} months`);
        doc.text(`Gender: ${child.gender || 'Not specified'}`);
        doc.text(`Blood Group: ${child.blood_group || 'Not specified'}`);
        doc.moveDown();
        
        doc.fontSize(16).fillColor('#27ae60').text('Vaccination Progress');
        doc.fontSize(24).fillColor('#2ecc71').text(`${Math.round((completedCount/totalCount)*100) || 0}%`, { align: 'center' });
        doc.fontSize(11).fillColor('#333').text(`Completed: ${completedCount} / ${totalCount} vaccines`, { align: 'center' });
        doc.moveDown();
        
        doc.fontSize(16).fillColor('#27ae60').text('Vaccination Schedule');
        const startY = doc.y;
        doc.fontSize(10).fillColor('#fff');
        doc.rect(50, startY, 500, 20).fill('#2ecc71');
        doc.fillColor('#fff').text('Vaccine', 55, startY + 5);
        doc.text('Due Date', 250, startY + 5);
        doc.text('Status', 380, startY + 5);
        doc.text('Administered', 450, startY + 5);
        
        let currentY = startY + 25;
        doc.fillColor('#333');
        for (const vaccine of vaccines.rows) {
            if (currentY > 700) { doc.addPage(); currentY = 50; }
            const dueDate = vaccine.scheduled_date ? new Date(vaccine.scheduled_date).toLocaleDateString() : 'Not scheduled';
            let status = vaccine.status || 'pending';
            let statusColor = status === 'completed' ? '#2ecc71' : (status === 'overdue' ? '#e74c3c' : '#f39c12');
            const administeredDate = vaccine.date_administered ? new Date(vaccine.date_administered).toLocaleDateString() : '-';
            
            doc.fontSize(9).fillColor('#333').text(vaccine.vaccine_name, 55, currentY);
            doc.text(dueDate, 250, currentY);
            doc.fillColor(statusColor).text(status.toUpperCase(), 380, currentY);
            doc.fillColor('#333').text(administeredDate, 450, currentY);
            currentY += 20;
        }
        
        doc.end();
    } catch (error) {
        console.error('PDF generation error:', error);
        res.status(500).json({ error: 'Failed to generate PDF' });
    }
});

module.exports = router;