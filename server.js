// server.js
const express = require('express');
const cors = require('cors');
const path = require('path');
const cron = require('node-cron');
const dotenv = require('dotenv');
const fs = require('fs');
const { initDatabase } = require('./database');
const { checkAndSendReminders } = require('./services/reminderService');
const { updateAllChildSchedules, getThisYearVaccines, getCompletedVaccinesCount, getTotalVaccinesCount } = require('./services/vaccineScheduler');

dotenv.config();

const app = express();
const PORT = process.env.PORT || 5000;

// Create upload directories if they don't exist
const uploadDirs = ['./uploads', './uploads/child-photos', './uploads/report-cards'];
uploadDirs.forEach(dir => {
    if (!fs.existsSync(dir)) {
        fs.mkdirSync(dir, { recursive: true });
    }
});

// Middleware
app.use(cors());
app.use(express.json({ limit: '10mb' }));
app.use(express.urlencoded({ extended: true, limit: '10mb' }));
app.use(express.static(path.join(__dirname, 'public')));
app.use('/uploads', express.static(path.join(__dirname, 'uploads')));

// Import routes
const authRoutes = require('./routes/auth');
const childrenRoutes = require('./routes/children');
const vaccineRoutes = require('./routes/vaccines');
const appointmentRoutes = require('./routes/appointments');
const reminderRoutes = require('./routes/reminders');
const chatbotRoutes = require('./routes/chatbot');
const clinicRoutes = require('./routes/clinics');
const reportRoutes = require('./routes/reports');

// Use routes
app.use('/api/auth', authRoutes);
app.use('/api/children', childrenRoutes);
app.use('/api/vaccines', vaccineRoutes);
app.use('/api/appointments', appointmentRoutes);
app.use('/api/reminders', reminderRoutes);
app.use('/api/chatbot', chatbotRoutes);
app.use('/api/clinics', clinicRoutes);
app.use('/api/reports', reportRoutes);

// Dashboard summary API - Shows only this year's vaccines
// Dashboard summary API - Add this to your server.js
// Dashboard summary API - Fixed version
app.get('/api/dashboard/summary', async (req, res) => {
    const authHeader = req.headers['authorization'];
    const token = authHeader && authHeader.split(' ')[1];
    
    if (!token) {
        return res.status(401).json({ error: 'Unauthorized' });
    }
    
    try {
        const jwt = require('jsonwebtoken');
        const decoded = jwt.verify(token, process.env.JWT_SECRET);
        const { getDb } = require('./database');
        const db = getDb();
        
        // Get all children for this user
        const childrenResult = await db.query('SELECT id FROM children WHERE user_id = $1', [decoded.id]);
        const children = childrenResult.rows;
        
        let totalUpcoming = 0;
        let totalOverdue = 0;
        let totalCompleted = 0;
        
        const today = new Date();
        today.setHours(0, 0, 0, 0);
        const todayStr = today.toISOString().split('T')[0];
        
        for (const child of children) {
            // Get upcoming vaccines (pending and scheduled_date >= today)
            const upcomingResult = await db.query(
                `SELECT COUNT(*) as count
                 FROM child_vaccine_schedule
                 WHERE child_id = $1 
                   AND status = 'pending'
                   AND scheduled_date >= $2::date`,
                [child.id, todayStr]
            );
            totalUpcoming += parseInt(upcomingResult.rows[0]?.count || 0);
            
            // Get overdue vaccines (pending and scheduled_date < today)
            const overdueResult = await db.query(
                `SELECT COUNT(*) as count
                 FROM child_vaccine_schedule
                 WHERE child_id = $1 
                   AND status = 'pending'
                   AND scheduled_date < $2::date`,
                [child.id, todayStr]
            );
            totalOverdue += parseInt(overdueResult.rows[0]?.count || 0);
            
            // Get completed vaccines
            const completedResult = await db.query(
                `SELECT COUNT(*) as count
                 FROM child_vaccine_schedule
                 WHERE child_id = $1 
                   AND status = 'completed'`,
                [child.id]
            );
            totalCompleted += parseInt(completedResult.rows[0]?.count || 0);
        }
        
        const totalVaccinesCount = await getTotalVaccinesCount();
        const totalPossible = children.length * totalVaccinesCount;
        const progressPercent = totalPossible > 0 ? Math.round((totalCompleted / totalPossible) * 100) : 0;
        
        // For upcoming count on dashboard, we show total pending (including future + overdue)
        // But since you have separate overdue count, we'll keep them separate
        res.json({
            childrenCount: children.length,
            upcomingCount: totalUpcoming,      // Pending vaccines with future dates
            overdueCount: totalOverdue,        // Pending vaccines with past dates
            completedCount: totalCompleted,
            progressPercent: progressPercent
        });
    } catch (error) {
        console.error('Dashboard summary error:', error);
        res.status(500).json({ error: 'Internal server error' });
    }
});

// Health check endpoint
app.get('/api/health', (req, res) => {
    res.json({ status: 'ok', timestamp: new Date().toISOString() });
});

// Serve frontend for all other routes
app.get('*', (req, res) => {
    res.sendFile(path.join(__dirname, 'public', 'index.html'));
});

// Initialize database and start server
async function startServer() {
    try {
        await initDatabase();
        
        // Update all child schedules on startup
        await updateAllChildSchedules();
        
        // Schedule reminder cron job - runs every day at 9:00 AM
        cron.schedule('0 9 * * *', async () => {
            console.log('Running reminder check...');
            await checkAndSendReminders();
        });
        
        app.listen(PORT, () => {
            console.log(`🚀 Server running on http://localhost:${PORT}`);
            console.log(`📧 Email reminders will be sent daily at 9:00 AM`);
            console.log(`💉 VacciTrack is ready to use!`);
        });
    } catch (error) {
        console.error('Failed to start server:', error);
        process.exit(1);
    }
}

startServer();