// services/vaccineScheduler.js
const { getDb } = require('../database');

async function calculateAgeInYears(dob) {
    const birthDate = new Date(dob);
    const today = new Date();
    let years = today.getFullYear() - birthDate.getFullYear();
    const m = today.getMonth() - birthDate.getMonth();
    if (m < 0 || (m === 0 && today.getDate() < birthDate.getDate())) {
        years--;
    }
    return Math.max(0, years);
}

async function scheduleVaccinesForChild(childId, dob, completedVaccineIds = []) {
    const db = getDb();
    
    console.log(`Scheduling vaccines for child ${childId} with completed IDs:`, completedVaccineIds);
    
    // First, delete existing schedule for this child
    await db.query('DELETE FROM child_vaccine_schedule WHERE child_id = $1', [childId]);
    
    // Get all vaccines
    const allVaccines = await db.query(
        `SELECT * FROM vaccines ORDER BY recommended_age_years ASC, recommended_age_months ASC`,
        []
    );
    
    let completedCount = 0;
    let pendingCount = 0;
    let overdueCount = 0;
    const today = new Date();
    today.setHours(0, 0, 0, 0);
    
    for (const vaccine of allVaccines.rows) {
        const isCompleted = completedVaccineIds.includes(vaccine.id);
        
        // Calculate scheduled date based on DOB
        let scheduledDate = new Date(dob);
        scheduledDate.setMonth(scheduledDate.getMonth() + vaccine.recommended_age_months);
        scheduledDate.setFullYear(scheduledDate.getFullYear() + vaccine.recommended_age_years);
        
        let status = 'pending';
        
        if (isCompleted) {
            status = 'completed';
            completedCount++;
        } else if (scheduledDate < today) {
            status = 'overdue';
            overdueCount++;
        } else {
            status = 'pending';
            pendingCount++;
        }
        
        await db.query(
            `INSERT INTO child_vaccine_schedule (child_id, vaccine_id, scheduled_date, status, completed_date)
             VALUES ($1, $2, $3, $4, $5)`,
            [childId, vaccine.id, scheduledDate, status, isCompleted ? null : null]
        );
    }
    
    console.log(`✅ Scheduled vaccines for child ${childId}: ${completedCount} completed, ${pendingCount} pending, ${overdueCount} overdue`);
    return { completedCount, pendingCount, overdueCount };
}

async function updateAllChildSchedules() {
    const db = getDb();
    const children = await db.query('SELECT id, date_of_birth FROM children');
    
    for (const child of children.rows) {
        // Get completed vaccines from vaccination_records
        const completedRecords = await db.query(`
            SELECT DISTINCT cvs.vaccine_id 
            FROM child_vaccine_schedule cvs
            JOIN vaccination_records vr ON cvs.id = vr.child_schedule_id
            WHERE cvs.child_id = $1
        `, [child.id]);
        
        const completedIds = completedRecords.rows.map(r => r.vaccine_id);
        await scheduleVaccinesForChild(child.id, child.date_of_birth, completedIds);
    }
    
    console.log('✅ All child schedules updated');
}

async function getUpcomingVaccines(childId, limit = 50) {
    const db = getDb();
    const today = new Date();
    today.setHours(0, 0, 0, 0);
    const todayStr = today.toISOString().split('T')[0];
    
    const result = await db.query(
        `SELECT cvs.*, v.vaccine_name, v.description, v.dose_number, v.is_mandatory, v.type, 
                v.painful_price, v.painless_price, v.brand
         FROM child_vaccine_schedule cvs
         JOIN vaccines v ON cvs.vaccine_id = v.id
         WHERE cvs.child_id = $1 
           AND cvs.status = 'pending'
           AND cvs.scheduled_date >= $2::date
         ORDER BY cvs.scheduled_date ASC
         LIMIT $3`,
        [childId, todayStr, limit]
    );
    
    return result.rows;
}

async function getOverdueVaccines(childId) {
    const db = getDb();
    const today = new Date();
    today.setHours(0, 0, 0, 0);
    const todayStr = today.toISOString().split('T')[0];
    
    const result = await db.query(
        `SELECT cvs.*, v.vaccine_name, v.description, v.dose_number, v.is_mandatory, v.type
         FROM child_vaccine_schedule cvs
         JOIN vaccines v ON cvs.vaccine_id = v.id
         WHERE cvs.child_id = $1 
           AND cvs.status = 'pending'
           AND cvs.scheduled_date < $2::date
         ORDER BY cvs.scheduled_date ASC`,
        [childId, todayStr]
    );
    
    return result.rows;
}

async function getThisYearVaccines(childId) {
    const db = getDb();
    const today = new Date();
    today.setHours(0, 0, 0, 0);
    const todayStr = today.toISOString().split('T')[0];
    
    const nextYear = new Date();
    nextYear.setFullYear(today.getFullYear() + 1);
    nextYear.setHours(0, 0, 0, 0);
    const nextYearStr = nextYear.toISOString().split('T')[0];
    
    const result = await db.query(
        `SELECT cvs.*, v.vaccine_name, v.description, v.dose_number, v.is_mandatory, v.type, v.brand
         FROM child_vaccine_schedule cvs
         JOIN vaccines v ON cvs.vaccine_id = v.id
         WHERE cvs.child_id = $1 
           AND cvs.status = 'pending'
           AND cvs.scheduled_date >= $2::date
           AND cvs.scheduled_date <= $3::date
         ORDER BY cvs.scheduled_date ASC`,
        [childId, todayStr, nextYearStr]
    );
    
    return result.rows;
}

async function getCompletedVaccinesCount(childId) {
    const db = getDb();
    const result = await db.query(
        'SELECT COUNT(*) FROM child_vaccine_schedule WHERE child_id = $1 AND status = $2',
        [childId, 'completed']
    );
    return parseInt(result.rows[0].count);
}

async function getTotalVaccinesCount() {
    const db = getDb();
    const result = await db.query('SELECT COUNT(*) FROM vaccines');
    return parseInt(result.rows[0].count);
}

async function getChildProgress(childId) {
    const completed = await getCompletedVaccinesCount(childId);
    const total = await getTotalVaccinesCount();
    const percentage = total > 0 ? Math.round((completed / total) * 100) : 0;
    
    return {
        completed,
        total,
        percentage
    };
}

module.exports = { 
    scheduleVaccinesForChild, 
    updateAllChildSchedules,
    calculateAgeInYears,
    getUpcomingVaccines,
    getOverdueVaccines,
    getThisYearVaccines,
    getCompletedVaccinesCount,
    getTotalVaccinesCount,
    getChildProgress
};