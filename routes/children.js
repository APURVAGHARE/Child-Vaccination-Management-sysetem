// routes/children.js
const express = require('express');
const multer = require('multer');
const path = require('path');
const fs = require('fs');
const { getDb } = require('../database');
const { authenticateToken } = require('../middleware/auth');
const { 
    scheduleVaccinesForChild, 
    getUpcomingVaccines, 
    getOverdueVaccines, 
    getCompletedVaccinesCount, 
    getTotalVaccinesCount,
    getChildProgress
} = require('../services/vaccineScheduler');
const router = express.Router();

// Configure multer for file uploads
const storage = multer.diskStorage({
    destination: function (req, file, cb) {
        let uploadPath = './uploads/';
        if (file.fieldname === 'photo') {
            uploadPath += 'child-photos/';
        } else if (file.fieldname === 'reportCard') {
            uploadPath += 'report-cards/';
        }
        if (!fs.existsSync(uploadPath)) {
            fs.mkdirSync(uploadPath, { recursive: true });
        }
        cb(null, uploadPath);
    },
    filename: function (req, file, cb) {
        const uniqueSuffix = Date.now() + '-' + Math.round(Math.random() * 1E9);
        cb(null, uniqueSuffix + path.extname(file.originalname));
    }
});

const upload = multer({ 
    storage: storage,
    limits: { fileSize: 5 * 1024 * 1024 },
    fileFilter: (req, file, cb) => {
        const allowedTypes = ['image/jpeg', 'image/png', 'image/jpg', 'application/pdf'];
        if (allowedTypes.includes(file.mimetype)) {
            cb(null, true);
        } else {
            cb(new Error('Invalid file type. Only JPEG, PNG, JPG, and PDF are allowed.'));
        }
    }
});

// Get all children for logged-in user
router.get('/', authenticateToken, async (req, res) => {
    const db = getDb();
    
    try {
        const totalVaccines = await getTotalVaccinesCount();
        const result = await db.query(
            `SELECT id, full_name, date_of_birth, gender, blood_group, weight, photo_url, notes, created_at 
             FROM children 
             WHERE user_id = $1 
             ORDER BY created_at DESC`,
            [req.user.id]
        );
        
        const children = result.rows;
        
        // Get progress for each child
        for (const child of children) {
            const progress = await getChildProgress(child.id);
            child.completed_vaccines = progress.completed;
            child.total_vaccines = progress.total;
            child.progress_percentage = progress.percentage;
        }
        
        res.json(children);
    } catch (error) {
        console.error('Get children error:', error);
        res.status(500).json({ error: 'Internal server error' });
    }
});

// Get single child with vaccine details
router.get('/:id', authenticateToken, async (req, res) => {
    const db = getDb();
    
    try {
        const childResult = await db.query(
            'SELECT id, full_name, date_of_birth, gender, blood_group, weight, photo_url, notes FROM children WHERE id = $1 AND user_id = $2',
            [req.params.id, req.user.id]
        );
        
        if (childResult.rows.length === 0) {
            return res.status(404).json({ error: 'Child not found' });
        }
        
        const child = childResult.rows[0];
        
        // Get all vaccines with their status
        const vaccinesResult = await db.query(`
            SELECT cvs.*, v.vaccine_name, v.description, v.dose_number, v.is_mandatory, v.type, 
                   v.painful_price, v.painless_price, v.brand,
                   vr.date_administered, vr.clinic_name, vr.doctor_name, vr.notes as administration_notes
            FROM child_vaccine_schedule cvs
            JOIN vaccines v ON cvs.vaccine_id = v.id
            LEFT JOIN vaccination_records vr ON cvs.id = vr.child_schedule_id
            WHERE cvs.child_id = $1
            ORDER BY cvs.scheduled_date ASC
        `, [req.params.id]);
        
        const upcomingVaccines = await getUpcomingVaccines(req.params.id, 50);
        const overdueVaccines = await getOverdueVaccines(req.params.id);
        const progress = await getChildProgress(req.params.id);
        
        res.json({
            child: child,
            vaccines: vaccinesResult.rows,
            upcomingVaccines: upcomingVaccines,
            overdueVaccines: overdueVaccines,
            completedCount: progress.completed,
            totalVaccines: progress.total,
            progressPercentage: progress.percentage
        });
    } catch (error) {
        console.error('Get child error:', error);
        res.status(500).json({ error: 'Internal server error' });
    }
});

// Add new child
router.post('/', authenticateToken, upload.fields([
    { name: 'photo', maxCount: 1 },
    { name: 'reportCard', maxCount: 1 }
]), async (req, res) => {
    const { full_name, date_of_birth, gender, blood_group, weight, notes, completedVaccines } = req.body;
    const db = getDb();
    
    let photoUrl = null;
    
    // Handle photo upload
    if (req.files && req.files['photo']) {
        photoUrl = `/uploads/child-photos/${req.files['photo'][0].filename}`;
    }
    
    // Parse completed vaccines from form data (these are vaccine IDs that parent ticked)
    let manualCompletedVaccines = [];
    if (completedVaccines) {
        manualCompletedVaccines = JSON.parse(completedVaccines);
        console.log('Parent selected completed vaccine IDs:', manualCompletedVaccines);
    }
    
    try {
        // Insert child
        const result = await db.query(
            `INSERT INTO children (user_id, full_name, date_of_birth, gender, blood_group, weight, photo_url, notes) 
             VALUES ($1, $2, $3, $4, $5, $6, $7, $8) 
             RETURNING id, full_name, date_of_birth, gender, blood_group, weight, photo_url`,
            [req.user.id, full_name, date_of_birth, gender, blood_group, weight || null, photoUrl, notes || null]
        );
        
        const child = result.rows[0];
        
        // Schedule vaccines for this child - pass the completed vaccine IDs
        await scheduleVaccinesForChild(child.id, date_of_birth, manualCompletedVaccines);
        
        // Also create vaccination records for completed vaccines
        for (const vaccineId of manualCompletedVaccines) {
            // Get the schedule ID for this vaccine
            const scheduleResult = await db.query(
                `SELECT id FROM child_vaccine_schedule WHERE child_id = $1 AND vaccine_id = $2`,
                [child.id, vaccineId]
            );
            
            if (scheduleResult.rows.length > 0) {
                // Create vaccination record
                await db.query(
                    `INSERT INTO vaccination_records (child_schedule_id, date_administered, clinic_name, notes)
                     VALUES ($1, $2, $3, $4)`,
                    [scheduleResult.rows[0].id, new Date(), 'Previous vaccination', 'Marked as completed during registration']
                );
            }
        }
        
        // Create welcome notification
        await db.query(
            `INSERT INTO notifications (user_id, child_id, title, message, type)
             VALUES ($1, $2, 'Child Registered', $3, 'child_added')`,
            [req.user.id, child.id, `${full_name} has been successfully registered.`]
        );
        
        const progress = await getChildProgress(child.id);
        
        res.status(201).json({ 
            child, 
            completedCount: progress.completed,
            totalVaccines: progress.total,
            message: `Child registered successfully! ${progress.completed}/${progress.total} vaccines marked as completed.`
        });
    } catch (error) {
        console.error('Add child error:', error);
        res.status(500).json({ error: 'Internal server error' });
    }
});

// Delete child
router.delete('/:id', authenticateToken, async (req, res) => {
    const db = getDb();
    
    try {
        // First verify child belongs to user
        const checkResult = await db.query(
            'SELECT id FROM children WHERE id = $1 AND user_id = $2',
            [req.params.id, req.user.id]
        );
        
        if (checkResult.rows.length === 0) {
            return res.status(404).json({ error: 'Child not found' });
        }
        
        // Delete child (cascade will delete schedules, appointments, notifications)
        await db.query('DELETE FROM children WHERE id = $1', [req.params.id]);
        
        res.json({ message: 'Child deleted successfully' });
    } catch (error) {
        console.error('Delete child error:', error);
        res.status(500).json({ error: 'Internal server error' });
    }
});

// Mark vaccine as completed
router.post('/:childId/vaccines/:scheduleId/complete', authenticateToken, async (req, res) => {
    const { childId, scheduleId } = req.params;
    const { date_administered, clinic_name, doctor_name, notes } = req.body;
    const db = getDb();
    
    try {
        // Verify child belongs to user
        const childCheck = await db.query(
            'SELECT id, full_name FROM children WHERE id = $1 AND user_id = $2',
            [childId, req.user.id]
        );
        
        if (childCheck.rows.length === 0) {
            return res.status(404).json({ error: 'Child not found' });
        }
        
        // Update vaccine status
        await db.query(
            `UPDATE child_vaccine_schedule 
             SET status = 'completed', completed_date = $1
             WHERE id = $2 AND child_id = $3`,
            [date_administered || new Date(), scheduleId, childId]
        );
        
        // Add vaccination record
        await db.query(
            `INSERT INTO vaccination_records (child_schedule_id, date_administered, clinic_name, doctor_name, notes)
             VALUES ($1, $2, $3, $4, $5)`,
            [scheduleId, date_administered || new Date(), clinic_name, doctor_name, notes]
        );
        
        res.json({ message: 'Vaccine marked as completed' });
    } catch (error) {
        console.error('Complete vaccine error:', error);
        res.status(500).json({ error: 'Internal server error' });
    }
});

module.exports = router;