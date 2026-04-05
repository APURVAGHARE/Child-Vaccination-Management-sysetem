// routes/appointments.js
const express = require('express');
const { getDb } = require('../database');
const { authenticateToken } = require('../middleware/auth');
const { sendAppointmentConfirmation, sendAppointmentReminder } = require('../services/emailService');
const router = express.Router();

// Get all appointments for user's children
router.get('/', authenticateToken, async (req, res) => {
    const db = getDb();
    try {
        const appointments = await db.query(`
            SELECT a.*, c.full_name as child_name, v.vaccine_name, v.type
            FROM appointments a
            JOIN children c ON a.child_id = c.id
            JOIN vaccines v ON a.vaccine_id = v.id
            WHERE c.user_id = $1
            ORDER BY a.appointment_date ASC
        `, [req.user.id]);
        res.json(appointments.rows);
    } catch (error) {
        console.error('Get appointments error:', error);
        res.status(500).json({ error: 'Internal server error' });
    }
});

// Create appointment
router.post('/', authenticateToken, async (req, res) => {
    const { child_id, vaccine_id, appointment_date, time_slot, clinic_name, clinic_address } = req.body;
    const db = getDb();
    
    try {
        const childCheck = await db.query('SELECT id, full_name FROM children WHERE id = $1 AND user_id = $2', [child_id, req.user.id]);
        if (childCheck.rows.length === 0) return res.status(404).json({ error: 'Child not found' });
        
        const vaccineCheck = await db.query('SELECT vaccine_name FROM vaccines WHERE id = $1', [vaccine_id]);
        const vaccineName = vaccineCheck.rows[0]?.vaccine_name || 'Vaccination';
        
        const result = await db.query(
            `INSERT INTO appointments (child_id, vaccine_id, appointment_date, time_slot, status, confirmation_sent)
             VALUES ($1, $2, $3, $4, 'booked', FALSE) RETURNING *`,
            [child_id, vaccine_id, appointment_date, time_slot]
        );
        
        // Send confirmation email
        await sendAppointmentConfirmation(
            req.user.email,
            req.user.full_name,
            childCheck.rows[0].full_name,
            vaccineName,
            appointment_date,
            time_slot,
            clinic_name || 'Selected Clinic',
            clinic_address || 'Address provided at clinic'
        );
        
        // Mark confirmation as sent
        await db.query('UPDATE appointments SET confirmation_sent = TRUE WHERE id = $1', [result.rows[0].id]);
        
        // Create notification
        await db.query(
            `INSERT INTO notifications (user_id, child_id, title, message, type)
             VALUES ($1, $2, 'Appointment Booked', 'Appointment scheduled for ${appointment_date} at ${time_slot} for ${vaccineName}', 'appointment')`,
            [req.user.id, child_id]
        );
        
        res.status(201).json(result.rows[0]);
    } catch (error) {
        console.error('Create appointment error:', error);
        res.status(500).json({ error: 'Internal server error' });
    }
});

// Update appointment status
router.put('/:id/status', authenticateToken, async (req, res) => {
    const { status } = req.body;
    const db = getDb();
    try {
        const result = await db.query(
            `UPDATE appointments SET status = $1 WHERE id = $2 AND child_id IN (SELECT id FROM children WHERE user_id = $3) RETURNING *`,
            [status, req.params.id, req.user.id]
        );
        if (result.rows.length === 0) return res.status(404).json({ error: 'Appointment not found' });
        res.json(result.rows[0]);
    } catch (error) {
        console.error('Update appointment error:', error);
        res.status(500).json({ error: 'Internal server error' });
    }
});

// Cancel appointment
router.delete('/:id', authenticateToken, async (req, res) => {
    const db = getDb();
    try {
        const result = await db.query(
            `UPDATE appointments SET status = 'cancelled' WHERE id = $1 AND child_id IN (SELECT id FROM children WHERE user_id = $2) RETURNING id`,
            [req.params.id, req.user.id]
        );
        if (result.rows.length === 0) return res.status(404).json({ error: 'Appointment not found' });
        res.json({ message: 'Appointment cancelled successfully' });
    } catch (error) {
        console.error('Cancel appointment error:', error);
        res.status(500).json({ error: 'Internal server error' });
    }
});

module.exports = router;