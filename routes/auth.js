// routes/auth.js
const express = require('express');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const { getDb } = require('../database');
const { sendWelcomeEmail } = require('../services/emailService');
const router = express.Router();

// Signup
router.post('/signup', async (req, res) => {
    const { full_name, email, mobile, password } = req.body;
    const db = getDb();
    
    try {
        const existingUser = await db.query('SELECT id FROM users WHERE email = $1 OR mobile = $2', [email, mobile]);
        if (existingUser.rows.length > 0) {
            return res.status(400).json({ error: 'Email or mobile already registered' });
        }
        
        const hashedPassword = await bcrypt.hash(password, 10);
        const result = await db.query(
            `INSERT INTO users (full_name, email, mobile, password_hash) VALUES ($1, $2, $3, $4) RETURNING id, full_name, email, mobile`,
            [full_name, email, mobile, hashedPassword]
        );
        
        const user = result.rows[0];
        const token = jwt.sign({ id: user.id, email: user.email, full_name: user.full_name }, process.env.JWT_SECRET, { expiresIn: '7d' });
        
        // Send welcome email (don't await, let it run in background)
        sendWelcomeEmail(email, full_name).catch(console.error);
        
        res.status(201).json({ token, user: { id: user.id, full_name: user.full_name, email: user.email, mobile: user.mobile } });
    } catch (error) {
        console.error('Signup error:', error);
        res.status(500).json({ error: 'Internal server error' });
    }
});

// Login
router.post('/login', async (req, res) => {
    const { email, password } = req.body;
    const db = getDb();
    
    try {
        const result = await db.query('SELECT * FROM users WHERE email = $1', [email]);
        if (result.rows.length === 0) {
            return res.status(401).json({ error: 'Invalid email or password' });
        }
        
        const user = result.rows[0];
        const validPassword = await bcrypt.compare(password, user.password_hash);
        
        if (!validPassword) {
            return res.status(401).json({ error: 'Invalid email or password' });
        }
        
        const token = jwt.sign({ id: user.id, email: user.email, full_name: user.full_name }, process.env.JWT_SECRET, { expiresIn: '7d' });
        
        res.json({ token, user: { id: user.id, full_name: user.full_name, email: user.email, mobile: user.mobile } });
    } catch (error) {
        console.error('Login error:', error);
        res.status(500).json({ error: 'Internal server error' });
    }
});

// Verify token
router.get('/verify', async (req, res) => {
    const token = req.headers.authorization?.split(' ')[1];
    if (!token) return res.status(401).json({ valid: false });
    try {
        const decoded = jwt.verify(token, process.env.JWT_SECRET);
        res.json({ valid: true, user: decoded });
    } catch (error) {
        res.json({ valid: false });
    }
});

// Forgot password
router.post('/forgot-password', async (req, res) => {
    const { email } = req.body;
    const db = getDb();
    try {
        const user = await db.query('SELECT id, full_name FROM users WHERE email = $1', [email]);
        if (user.rows.length === 0) return res.status(404).json({ error: 'Email not found' });
        
        const resetToken = jwt.sign({ id: user.rows[0].id, email: email }, process.env.JWT_SECRET, { expiresIn: '1h' });
        const resetLink = `http://localhost:5000/reset-password.html?token=${resetToken}`;
        
        const { sendEmail } = require('../services/emailService');
        await sendEmail(email, 'Password Reset Request - VacciTrack', `
            <div style="font-family: Arial; padding: 20px;">
                <h2>Password Reset Request</h2>
                <p>Hello ${user.rows[0].full_name},</p>
                <p>Click the link below to reset your password. This link expires in 1 hour.</p>
                <a href="${resetLink}" style="background: #2ecc71; color: white; padding: 10px 20px; text-decoration: none; border-radius: 8px;">Reset Password</a>
                <p>If you didn't request this, please ignore this email.</p>
            </div>
        `);
        
        res.json({ message: 'Password reset link sent to your email' });
    } catch (error) {
        console.error('Forgot password error:', error);
        res.status(500).json({ error: 'Internal server error' });
    }
});

// Reset password
router.post('/reset-password', async (req, res) => {
    const { token, newPassword } = req.body;
    const db = getDb();
    try {
        const decoded = jwt.verify(token, process.env.JWT_SECRET);
        const hashedPassword = await bcrypt.hash(newPassword, 10);
        await db.query('UPDATE users SET password_hash = $1 WHERE id = $2', [hashedPassword, decoded.id]);
        res.json({ message: 'Password reset successful' });
    } catch (error) {
        console.error('Reset password error:', error);
        res.status(400).json({ error: 'Invalid or expired token' });
    }
});

module.exports = router;