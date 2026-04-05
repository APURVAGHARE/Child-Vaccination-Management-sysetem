// routes/clinics.js
const express = require('express');
const { getDb } = require('../database');
const { authenticateToken } = require('../middleware/auth');
const router = express.Router();

// Search clinics from local database
router.post('/search', authenticateToken, async (req, res) => {
    const { location, station } = req.body;
    const db = getDb();
    
    try {
        let query = `
            SELECT 
                id,
                hospital_name as name,
                doctor_name,
                speciality,
                location_station as station,
                contact_number as phone,
                'hospital' as type
            FROM pediatric_hospitals
        `;
        
        let params = [];
        let searchTerm = location || station;
        
        if (searchTerm) {
            // Search by station name (case insensitive)
            query += ` WHERE LOWER(location_station) LIKE LOWER($1)`;
            params.push(`%${searchTerm}%`);
        }
        
        query += ` ORDER BY location_station ASC`;
        
        const result = await db.query(query, params);
        
        // Format the response
        const clinics = result.rows.map(clinic => ({
            id: clinic.id,
            name: clinic.name,
            doctor_name: clinic.doctor_name,
            speciality: clinic.speciality,
            station: clinic.station,
            address: `${clinic.name}, ${clinic.station} Station area`,
            phone: clinic.phone,
            type: clinic.type,
            rating: 4.5, // Default rating
            distance: null
        }));
        
        // Get unique stations for suggestions
        const stationsResult = await db.query(`
            SELECT DISTINCT location_station 
            FROM pediatric_hospitals 
            ORDER BY location_station ASC
            LIMIT 20
        `);
        
        const suggestions = stationsResult.rows.map(s => s.location_station);
        
        res.json({
            success: true,
            clinics: clinics,
            count: clinics.length,
            suggestions: suggestions,
            message: clinics.length > 0 ? `Found ${clinics.length} clinics near ${searchTerm || 'your area'}` : 'No clinics found in this area'
        });
        
    } catch (error) {
        console.error('Clinic search error:', error);
        res.status(500).json({ 
            success: false, 
            error: 'Failed to search clinics',
            clinics: [],
            count: 0
        });
    }
});

// Get clinic by ID
router.get('/:id', authenticateToken, async (req, res) => {
    const db = getDb();
    try {
        const result = await db.query(
            `SELECT * FROM pediatric_hospitals WHERE id = $1`,
            [req.params.id]
        );
        
        if (result.rows.length === 0) {
            return res.status(404).json({ error: 'Clinic not found' });
        }
        
        res.json(result.rows[0]);
    } catch (error) {
        console.error('Get clinic error:', error);
        res.status(500).json({ error: 'Internal server error' });
    }
});

// Get all unique stations for dropdown
router.get('/stations/list', authenticateToken, async (req, res) => {
    const db = getDb();
    try {
        const result = await db.query(`
            SELECT DISTINCT location_station as station, COUNT(*) as clinic_count
            FROM pediatric_hospitals 
            GROUP BY location_station 
            ORDER BY location_station ASC
        `);
        res.json(result.rows);
    } catch (error) {
        console.error('Get stations error:', error);
        res.status(500).json({ error: 'Internal server error' });
    }
});

// Get clinics by specific station
router.get('/station/:stationName', authenticateToken, async (req, res) => {
    const { stationName } = req.params;
    const db = getDb();
    
    try {
        const result = await db.query(
            `SELECT * FROM pediatric_hospitals 
             WHERE LOWER(location_station) = LOWER($1)
             ORDER BY hospital_name ASC`,
            [stationName]
        );
        
        res.json({
            success: true,
            station: stationName,
            clinics: result.rows,
            count: result.rows.length
        });
    } catch (error) {
        console.error('Get clinics by station error:', error);
        res.status(500).json({ error: 'Internal server error' });
    }
});

module.exports = router;