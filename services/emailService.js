// services/emailService.js
const nodemailer = require('nodemailer');

let transporter = null;

function initTransporter() {
    if (!transporter) {
        transporter = nodemailer.createTransport({
            service: 'gmail',
            auth: { user: process.env.EMAIL_USER, pass: process.env.EMAIL_PASS }
        });
    }
    return transporter;
}

async function sendEmail(to, subject, htmlContent) {
    try {
        const transporter = initTransporter();
        const info = await transporter.sendMail({
            from: `"VacciTrack 💉" <${process.env.EMAIL_USER}>`,
            to: to,
            subject: subject,
            html: htmlContent
        });
        console.log('Email sent:', info.messageId);
        return { success: true, messageId: info.messageId };
    } catch (error) {
        console.error('Email error:', error);
        return { success: false, error: error.message };
    }
}

async function sendAppointmentConfirmation(userEmail, userName, childName, vaccineName, appointmentDate, timeSlot, clinicName, clinicAddress) {
    const subject = `✅ Appointment Confirmed: ${vaccineName} for ${childName}`;
    const formattedDate = new Date(appointmentDate).toLocaleDateString('en-US', { weekday: 'long', year: 'numeric', month: 'long', day: 'numeric' });
    
    const html = `
        <!DOCTYPE html>
        <html>
        <head><style>
            body { font-family: 'Inter', Arial, sans-serif; background: #f0fdf4; margin: 0; padding: 20px; }
            .container { max-width: 550px; margin: 0 auto; background: white; border-radius: 24px; overflow: hidden; box-shadow: 0 20px 40px rgba(0,0,0,0.1); }
            .header { background: linear-gradient(135deg, #2ecc71, #27ae60); padding: 30px; text-align: center; }
            .header h1 { color: white; margin: 0; }
            .content { padding: 30px; }
            .details { background: #f9fffb; border-radius: 16px; padding: 20px; margin: 20px 0; }
            .button { display: inline-block; background: #2ecc71; color: white; text-decoration: none; padding: 12px 28px; border-radius: 40px; font-weight: bold; }
            .footer { background: #f9fffb; padding: 20px; text-align: center; font-size: 12px; color: #7f8c8d; }
        </style></head>
        <body>
            <div class="container">
                <div class="header"><h1>💉 VacciTrack</h1><p>Appointment Confirmed</p></div>
                <div class="content">
                    <h2>Hello ${userName},</h2>
                    <p>Your appointment has been successfully booked!</p>
                    <div class="details">
                        <p><strong>👶 Child:</strong> ${childName}</p>
                        <p><strong>💉 Vaccine:</strong> ${vaccineName}</p>
                        <p><strong>📅 Date:</strong> ${formattedDate}</p>
                        <p><strong>⏰ Time:</strong> ${timeSlot}</p>
                        <p><strong>🏥 Clinic:</strong> ${clinicName}</p>
                        <p><strong>📍 Address:</strong> ${clinicAddress}</p>
                    </div>
                    <a href="http://localhost:5000/dashboard.html" class="button">📋 View My Schedule</a>
                </div>
                <div class="footer"><p>© VacciTrack - Keeping children healthy, one vaccine at a time 💚</p></div>
            </div>
        </body>
        </html>
    `;
    return await sendEmail(userEmail, subject, html);
}

async function sendAppointmentReminder(userEmail, userName, childName, vaccineName, appointmentDate, timeSlot, clinicName) {
    const subject = `🔔 Reminder: ${vaccineName} appointment tomorrow for ${childName}`;
    const formattedDate = new Date(appointmentDate).toLocaleDateString('en-US', { weekday: 'long', year: 'numeric', month: 'long', day: 'numeric' });
    
    const html = `
        <!DOCTYPE html>
        <html>
        <head><style>
            body { font-family: 'Inter', Arial, sans-serif; background: #f0fdf4; margin: 0; padding: 20px; }
            .container { max-width: 550px; margin: 0 auto; background: white; border-radius: 24px; overflow: hidden; box-shadow: 0 20px 40px rgba(0,0,0,0.1); }
            .header { background: linear-gradient(135deg, #f39c12, #e67e22); padding: 30px; text-align: center; }
            .header h1 { color: white; margin: 0; }
            .content { padding: 30px; }
            .reminder-box { background: #fef5e7; border-left: 4px solid #f39c12; padding: 20px; margin: 20px 0; border-radius: 12px; }
            .button { display: inline-block; background: #f39c12; color: white; text-decoration: none; padding: 12px 28px; border-radius: 40px; font-weight: bold; }
        </style></head>
        <body>
            <div class="container">
                <div class="header"><h1>🔔 VacciTrack Reminder</h1></div>
                <div class="content">
                    <h2>Hello ${userName},</h2>
                    <p>This is a reminder for your child's vaccination appointment <strong>tomorrow</strong>!</p>
                    <div class="reminder-box">
                        <p><strong>👶 Child:</strong> ${childName}</p>
                        <p><strong>💉 Vaccine:</strong> ${vaccineName}</p>
                        <p><strong>📅 Date:</strong> ${formattedDate}</p>
                        <p><strong>⏰ Time:</strong> ${timeSlot}</p>
                        <p><strong>🏥 Clinic:</strong> ${clinicName}</p>
                    </div>
                    <a href="http://localhost:5000/dashboard.html" class="button">📋 View Details</a>
                </div>
                <div class="footer"><p>© VacciTrack - Keeping children healthy, one vaccine at a time 💚</p></div>
            </div>
        </body>
        </html>
    `;
    return await sendEmail(userEmail, subject, html);
}

async function sendVaccinationReminder(userEmail, userName, childName, vaccineName, dueDate, daysLeft) {
    const subject = `💉 Vaccination Reminder: ${vaccineName} for ${childName}`;
    let urgencyColor = '#2ecc71';
    let urgencyText = 'Upcoming';
    if (daysLeft <= 1) { urgencyColor = '#e74c3c'; urgencyText = 'URGENT - Tomorrow'; }
    else if (daysLeft <= 3) { urgencyColor = '#f39c12'; urgencyText = 'Soon'; }
    
    const formattedDate = new Date(dueDate).toLocaleDateString('en-US', { weekday: 'long', year: 'numeric', month: 'long', day: 'numeric' });
    const html = `
        <!DOCTYPE html>
        <html>
        <head><style>
            body { font-family: 'Inter', Arial, sans-serif; background: #f0fdf4; margin: 0; padding: 20px; }
            .container { max-width: 550px; margin: 0 auto; background: white; border-radius: 24px; overflow: hidden; }
            .header { background: linear-gradient(135deg, #2ecc71, #27ae60); padding: 30px; text-align: center; }
            .header h1 { color: white; margin: 0; }
            .content { padding: 30px; }
            .urgency-badge { display: inline-block; background: ${urgencyColor}; color: white; padding: 8px 16px; border-radius: 40px; font-size: 14px; font-weight: bold; }
            .vaccine-card { background: #f9fffb; border-radius: 16px; padding: 20px; margin: 20px 0; }
            .button { background: #2ecc71; color: white; text-decoration: none; padding: 12px 28px; border-radius: 40px; display: inline-block; }
        </style></head>
        <body>
            <div class="container">
                <div class="header"><h1>💉 VacciTrack</h1></div>
                <div class="content">
                    <div class="urgency-badge">${urgencyText}</div>
                    <h2>Hello ${userName},</h2>
                    <p>Reminder for <strong>${childName}</strong>'s vaccination:</p>
                    <div class="vaccine-card">
                        <p><strong>💉 Vaccine:</strong> ${vaccineName}</p>
                        <p><strong>📅 Due Date:</strong> ${formattedDate}</p>
                        <p><strong>⏰ Days left:</strong> ${daysLeft} day${daysLeft !== 1 ? 's' : ''}</p>
                    </div>
                    <a href="http://localhost:5000/dashboard.html" class="button">📋 View Schedule</a>
                </div>
            </div>
        </body>
        </html>
    `;
    return await sendEmail(userEmail, subject, html);
}

async function sendWelcomeEmail(userEmail, userName) {
    const subject = "🎉 Welcome to VacciTrack!";
    const html = `
        <!DOCTYPE html>
        <html>
        <head><style>
            body { font-family: 'Inter', Arial, sans-serif; background: #f0fdf4; margin: 0; padding: 20px; }
            .container { max-width: 550px; margin: 0 auto; background: white; border-radius: 24px; overflow: hidden; }
            .header { background: linear-gradient(135deg, #2ecc71, #27ae60); padding: 30px; text-align: center; }
            .header h1 { color: white; margin: 0; }
            .content { padding: 30px; }
            .button { background: #2ecc71; color: white; text-decoration: none; padding: 12px 28px; border-radius: 40px; display: inline-block; }
        </style></head>
        <body>
            <div class="container">
                <div class="header"><h1>💉 Welcome to VacciTrack!</h1></div>
                <div class="content">
                    <h2>Hello ${userName},</h2>
                    <p>Thank you for joining VacciTrack! We're excited to help you keep track of your child's vaccination journey.</p>
                    <p>With VacciTrack, you can:</p>
                    <ul><li>📅 Track all vaccinations from 0-18 years</li><li>🔔 Get timely reminders before each vaccine</li><li>📊 View progress reports</li><li>🏥 Find nearby clinics and book appointments</li></ul>
                    <a href="http://localhost:5000/dashboard.html" class="button">🚀 Go to Dashboard</a>
                </div>
            </div>
        </body>
        </html>
    `;
    return await sendEmail(userEmail, subject, html);
}

module.exports = { sendEmail, sendAppointmentConfirmation, sendAppointmentReminder, sendVaccinationReminder, sendWelcomeEmail };