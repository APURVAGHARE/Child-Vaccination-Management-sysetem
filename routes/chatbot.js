const express = require('express');
const axios = require('axios');
const { authenticateToken } = require('../middleware/auth');
const router = express.Router();

// In-memory conversation storage (per user)
const userConversations = new Map();
const MAX_MESSAGES = 56;

// System prompt for the chatbot
const SYSTEM_PROMPT = `You are VacciBot, a professional child vaccination assistant for VacciTrack.

Your role:
- Provide medically safe and accurate information about childhood vaccinations (0-18 years)
- Help parents with vaccine schedules, side effects, and general child health
- Keep answers simple, clear, and easy for parents to understand
- Be friendly, empathetic, and encouraging
- If unsure about any medical advice, always advise consulting a pediatrician
- Never give medical prescriptions or diagnose conditions

Be concise but informative. Use emojis occasionally to make responses friendly.`;

// Get or create conversation history for a user
function getUserConversation(userId) {
    if (!userConversations.has(userId)) {
        userConversations.set(userId, []);
    }
    return userConversations.get(userId);
}

// Add message to conversation history
function addToConversation(userId, role, content) {
    const conv = getUserConversation(userId);
    conv.push({ role, content, timestamp: new Date().toISOString() });
    
    while (conv.length > MAX_MESSAGES) {
        conv.shift();
    }
    return conv;
}

// Clear conversation history
function clearConversation(userId) {
    userConversations.delete(userId);
}

// Chatbot endpoint
router.post('/message', authenticateToken, async (req, res) => {
    const { message, clearHistory } = req.body;
    const userId = req.user.id;

    if (clearHistory) {
        clearConversation(userId);
        return res.json({ 
            reply: "✨ Conversation cleared! How can I help you today?",
            historyCleared: true 
        });
    }

    if (!message) {
        return res.status(400).json({ error: 'Message is required' });
    }

    try {
        const conversation = getUserConversation(userId);
       const messages = [
    { role: 'system', content: SYSTEM_PROMPT },
    ...conversation
        .slice(-MAX_MESSAGES + 1)
        .map(msg => ({
            role: msg.role,
            content: msg.content
        })),
    { role: 'user', content: message }
];
        addToConversation(userId, 'user', message);

        if (!process.env.GROQ_API_KEY || process.env.GROQ_API_KEY === 'your_groq_api_key_here') {
            const localReply = getLocalResponse(message);
            addToConversation(userId, 'assistant', localReply);
            return res.json({ reply: localReply, mode: 'local' });
        }

        const response = await axios.post(
            'https://api.groq.com/openai/v1/chat/completions',
            {
                model: 'llama-3.3-70b-versatile',
                messages: messages,
                temperature: 0.7,
                max_tokens: 500
            },
            {
                headers: {
                    Authorization: `Bearer ${process.env.GROQ_API_KEY}`,
                    'Content-Type': 'application/json'
                }
            }
        );

        const reply = response.data.choices[0].message.content;
        addToConversation(userId, 'assistant', reply);
        res.json({ reply: reply, mode: 'groq' });

    } catch (error) {
        console.error('Chatbot error:', error.response?.data || error.message);
        const localReply = getLocalResponse(message);
        addToConversation(userId, 'assistant', localReply);
        res.json({ reply: localReply, mode: 'fallback' });
    }
});

// Download conversation as TEXT file (clean format)
router.get('/download/txt', authenticateToken, async (req, res) => {
    const userId = req.user.id;
    const conversation = getUserConversation(userId);
    const user = req.user;
    
    // Build text content
    let textContent = `╔══════════════════════════════════════════════════════════════╗\n`;
    textContent += `║                    VACCIBOT CHAT HISTORY                        ║\n`;
    textContent += `╚══════════════════════════════════════════════════════════════════╝\n\n`;
    textContent += `📅 Exported on: ${new Date().toLocaleString()}\n`;
    textContent += `👤 User: ${user.full_name || 'User'} (${user.email || 'N/A'})\n`;
    textContent += `💬 Total Messages: ${conversation.length}\n`;
    textContent += `━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━\n\n`;
    
    for (let i = 0; i < conversation.length; i++) {
        const msg = conversation[i];
        const isUser = msg.role === 'user';
        const role = isUser ? '👤 YOU' : '🤖 VacciBot';
        const time = msg.timestamp ? new Date(msg.timestamp).toLocaleString() : '';
        
        textContent += `┌─ [${i + 1}] ${role} ${time ? `(${time})` : ''}\n`;
        textContent += `│\n`;
        
        // Format message content with proper wrapping
        const lines = msg.content.split('\n');
        for (const line of lines) {
            if (line.trim() === '') {
                textContent += `│\n`;
            } else {
                // Wrap long lines at 70 characters
                const wrappedLines = wrapText(line, 70);
                for (const wrappedLine of wrappedLines) {
                    textContent += `│ ${wrappedLine}\n`;
                }
            }
        }
        
        textContent += `│\n`;
        textContent += `└──────────────────────────────────────────────────────────────────\n\n`;
    }
    
    textContent += `\n╔══════════════════════════════════════════════════════════════╗\n`;
    textContent += `║              End of Conversation History                        ║\n`;
    textContent += `╚══════════════════════════════════════════════════════════════════╝\n`;
    textContent += `\n© VacciTrack - Keeping children healthy, one vaccine at a time 💚\n`;
    
    res.setHeader('Content-Type', 'text/plain; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="vaccibot_chat_${Date.now()}.txt"`);
    res.setHeader('Cache-Control', 'no-cache');
    res.send(textContent);
});

// Helper function to wrap text at specified length
function wrapText(text, maxLength) {
    const words = text.split(' ');
    const lines = [];
    let currentLine = '';
    
    for (const word of words) {
        if ((currentLine + ' ' + word).length <= maxLength) {
            currentLine += (currentLine ? ' ' : '') + word;
        } else {
            if (currentLine) lines.push(currentLine);
            currentLine = word;
        }
    }
    if (currentLine) lines.push(currentLine);
    return lines;
}

// Get conversation history
router.get('/history', authenticateToken, async (req, res) => {
    const userId = req.user.id;
    const conversation = getUserConversation(userId);
    res.json({ history: conversation, length: conversation.length });
});

// Clear conversation
router.delete('/history', authenticateToken, async (req, res) => {
    const userId = req.user.id;
    clearConversation(userId);
    res.json({ message: 'Conversation history cleared successfully' });
});

// Local fallback responses
function getLocalResponse(message) {
    const lowerMsg = message.toLowerCase();
    
    const responses = {
        'fever': "🌡️ Mild fever (up to 101°F) after vaccination is normal and shows the immune system is responding. Give plenty of fluids, use cool compresses, and give paracetamol as prescribed. If fever exceeds 102°F or lasts more than 3 days, consult your pediatrician.",
        'bcg': "💉 BCG Vaccine: Protects against Tuberculosis (TB). Given at birth or as soon as possible. Single dose only. May leave a small scar - this is normal!",
        'mmr': "💉 MMR Vaccine: Protects against Measles, Mumps, Rubella. First dose at 9 months, second at 15 months (or 4-6 years). Extremely important!",
        'schedule': "📅 Complete schedule: Birth (BCG, OPV, Hep B) → 6,10,14 weeks (Pentavalent, OPV, Rotavirus, PCV) → 9 months (MMR, JE) → 12 months (Hep A) → 15 months (MMR-2) → 18 months (DPT Booster) → 4-6 years (DPT-2) → 10-16 years (Tdap, HPV).",
        'side effect': "✅ Common side effects (normal): mild fever, fussiness, soreness at injection site. These resolve in 1-2 days. Severe reactions are extremely rare.",
        'missed': "Don't worry! Contact your pediatrician for a catch-up schedule. Most vaccines can be given late. Early catch-up is better!",
        'hello': "👋 Hello! I'm VacciBot, your child vaccination assistant. Ask me about vaccines, schedules, side effects, or any concerns!",
        'help': "💚 I can help you with:\n• Vaccine information (BCG, MMR, DPT, etc.)\n• Vaccination schedules (0-18 years)\n• Side effects and what to expect\n• Missed vaccine catch-up advice\n• Vaccine safety and importance"
    };
    
    for (const [key, response] of Object.entries(responses)) {
        if (lowerMsg.includes(key)) {
            return response;
        }
    }
    
    return "💚 I'm here to help with child vaccination! You can ask me about:\n\n• Specific vaccines (BCG, MMR, DPT, HPV, etc.)\n• Vaccination schedule by age\n• Side effects and fever management\n• What to do if a vaccine was missed\n\nWhat would you like to know?";
}

module.exports = router;