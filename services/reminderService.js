// services/reminderService.js
const { getDb } = require('../database');
const { sendVaccinationReminder, sendAppointmentReminder } = require('./emailService');

async function checkAndSendReminders() {
    const db = getDb();
    const today = new Date();
    today.setHours(0, 0, 0, 0);
    
    // Get users with reminder settings
    const users = await db.query(`
        SELECT u.id, u.email, u.full_name, COALESCE(rs.days_before, 2) as reminder_days, rs.email_enabled
        FROM users u 
        LEFT JOIN reminder_settings rs ON u.id = rs.user_id
        WHERE rs.email_enabled = TRUE OR rs.email_enabled IS NULL
    `);
    
    for (const user of users.rows) {
        // Check for upcoming vaccines
        const upcomingVaccines = await db.query(`
            SELECT c.full_name as child_name, v.vaccine_name, cvs.scheduled_date, cvs.id as schedule_id,
                   EXTRACT(DAY FROM (cvs.scheduled_date - $1::date)) as days_left
            FROM child_vaccine_schedule cvs
            JOIN children c ON cvs.child_id = c.id
            JOIN vaccines v ON cvs.vaccine_id = v.id
            WHERE c.user_id = $2 AND cvs.status = 'pending' AND cvs.reminder_sent = FALSE
              AND cvs.scheduled_date > $1::date
              AND EXTRACT(DAY FROM (cvs.scheduled_date - $1::date)) <= $3
            ORDER BY cvs.scheduled_date ASC
        `, [today.toISOString().split('T')[0], user.id, user.reminder_days]);
        
        for (const vaccine of upcomingVaccines.rows) {
            const emailSent = await sendVaccinationReminder(
                user.email, 
                user.full_name, 
                vaccine.child_name, 
                vaccine.vaccine_name, 
                vaccine.scheduled_date, 
                vaccine.days_left
            );
            if (emailSent.success) {
                await db.query('UPDATE child_vaccine_schedule SET reminder_sent = TRUE WHERE id = $1', [vaccine.schedule_id]);
                console.log(`✅ Reminder sent for ${vaccine.child_name} - ${vaccine.vaccine_name}`);
            }
        }
        
        // Check for appointment reminders (1 day before)
        const upcomingAppointments = await db.query(`
            SELECT a.*, c.full_name as child_name, v.vaccine_name, u.email, u.full_name as user_name
            FROM appointments a
            JOIN children c ON a.child_id = c.id
            JOIN vaccines v ON a.vaccine_id = v.id
            JOIN users u ON c.user_id = u.id
            WHERE a.status = 'booked' AND a.reminder_sent = FALSE
              AND a.appointment_date = $1::date + INTERVAL '1 day'
        `, [today]);
        
        for (const apt of upcomingAppointments.rows) {
            const emailSent = await sendAppointmentReminder(
                apt.email, 
                apt.user_name, 
                apt.child_name, 
                apt.vaccine_name, 
                apt.appointment_date, 
                apt.time_slot, 
                apt.clinic_name || 'Your clinic'
            );
            if (emailSent.success) {
                await db.query('UPDATE appointments SET reminder_sent = TRUE WHERE id = $1', [apt.id]);
                console.log(`✅ Appointment reminder sent for ${apt.child_name}`);
            }
        }
    }
}

async function getUserReminderSettings(userId) {
    const db = getDb();
    const result = await db.query('SELECT * FROM reminder_settings WHERE user_id = $1', [userId]);
    if (result.rows.length === 0) {
        await db.query('INSERT INTO reminder_settings (user_id, days_before, email_enabled) VALUES ($1, 2, TRUE)', [userId]);
        return { days_before: 2, email_enabled: true };
    }
    return result.rows[0];
}

async function updateReminderSettings(userId, daysBefore, emailEnabled) {
    const db = getDb();
    await db.query(`INSERT INTO reminder_settings (user_id, days_before, email_enabled) 
        VALUES ($1, $2, $3) 
        ON CONFLICT (user_id) DO UPDATE SET days_before = $2, email_enabled = $3, updated_at = CURRENT_TIMESTAMP`, 
        [userId, daysBefore, emailEnabled]);
    await db.query('UPDATE users SET reminder_days = $1 WHERE id = $2', [daysBefore, userId]);
    return { success: true };
}

module.exports = { checkAndSendReminders, getUserReminderSettings, updateReminderSettings };