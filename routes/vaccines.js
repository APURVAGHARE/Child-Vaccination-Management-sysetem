// routes/vaccines.js
const express = require('express');
const { getDb } = require('../database');
const { authenticateToken } = require('../middleware/auth');
const router = express.Router();

// Get all vaccines (master schedule)
router.get('/', authenticateToken, async (req, res) => {
    const db = getDb();
    try {
        const vaccines = await db.query(`
            SELECT *, 
            CONCAT(recommended_age_years, ' years ', recommended_age_months, ' months') AS age_display 
            FROM vaccines 
            ORDER BY recommended_age_years ASC, recommended_age_months ASC, dose_number ASC
        `);
        res.json(vaccines.rows);
    } catch (error) {
        console.error('Get vaccines error:', error);
        res.status(500).json({ error: 'Internal server error' });
    }
});

// Get vaccine details
router.get('/:id', authenticateToken, async (req, res) => {
    const db = getDb();
    try {
        const vaccine = await db.query('SELECT * FROM vaccines WHERE id = $1', [req.params.id]);
        if (vaccine.rows.length === 0) return res.status(404).json({ error: 'Vaccine not found' });
        res.json(vaccine.rows[0]);
    } catch (error) {
        console.error('Get vaccine error:', error);
        res.status(500).json({ error: 'Internal server error' });
    }
});

module.exports = router;