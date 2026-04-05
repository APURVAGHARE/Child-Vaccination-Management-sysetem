// routes/reminders.js
const express = require('express');
const { getDb } = require('../database');
const { authenticateToken } = require('../middleware/auth');
const { getUserReminderSettings, updateReminderSettings } = require('../services/reminderService');
const router = express.Router();

// Get user's reminder settings
router.get('/settings', authenticateToken, async (req, res) => {
    try {
        const settings = await getUserReminderSettings(req.user.id);
        res.json(settings);
    } catch (error) {
        console.error('Get reminder settings error:', error);
        res.status(500).json({ error: 'Internal server error' });
    }
});

// Update reminder settings
router.put('/settings', authenticateToken, async (req, res) => {
    const { days_before, email_enabled } = req.body;
    try {
        await updateReminderSettings(req.user.id, days_before, email_enabled);
        res.json({ message: 'Reminder settings updated successfully' });
    } catch (error) {
        console.error('Update reminder settings error:', error);
        res.status(500).json({ error: 'Internal server error' });
    }
});

// Get all notifications for user
router.get('/notifications', authenticateToken, async (req, res) => {
    const db = getDb();
    try {
        const notifications = await db.query(`
            SELECT n.*, c.full_name as child_name
            FROM notifications n
            LEFT JOIN children c ON n.child_id = c.id
            WHERE n.user_id = $1
            ORDER BY n.created_at DESC
            LIMIT 50
        `, [req.user.id]);
        res.json(notifications.rows);
    } catch (error) {
        console.error('Get notifications error:', error);
        res.status(500).json({ error: 'Internal server error' });
    }
});

// Mark notification as read
router.put('/notifications/:id/read', authenticateToken, async (req, res) => {
    const db = getDb();
    try {
        await db.query('UPDATE notifications SET is_read = TRUE WHERE id = $1 AND user_id = $2', [req.params.id, req.user.id]);
        res.json({ message: 'Notification marked as read' });
    } catch (error) {
        console.error('Mark notification read error:', error);
        res.status(500).json({ error: 'Internal server error' });
    }
});

// Mark all notifications as read
router.put('/notifications/read-all', authenticateToken, async (req, res) => {
    const db = getDb();
    try {
        await db.query('UPDATE notifications SET is_read = TRUE WHERE user_id = $1 AND is_read = FALSE', [req.user.id]);
        res.json({ message: 'All notifications marked as read' });
    } catch (error) {
        console.error('Mark all notifications read error:', error);
        res.status(500).json({ error: 'Internal server error' });
    }
});

// Get unread count
router.get('/notifications/unread/count', authenticateToken, async (req, res) => {
    const db = getDb();
    try {
        const result = await db.query('SELECT COUNT(*) as count FROM notifications WHERE user_id = $1 AND is_read = FALSE', [req.user.id]);
        res.json({ count: parseInt(result.rows[0].count) });
    } catch (error) {
        console.error('Get unread count error:', error);
        res.status(500).json({ error: 'Internal server error' });
    }
});

module.exports = router;