const express = require('express');
const router = express.Router();
const Workspace = require('../models/workSpace'); 
const auth = require('../middleware/authMiddleware'); 

const { requireObjectIdParam } = require('../utils/validate');

const MAX_CODE_CHARS = 64000;
const MAX_CHAT_MESSAGES = 100;
const MAX_MESSAGE_CHARS = 20000;
const CHAT_ROLES = new Set(['user', 'bot', 'model', 'system']);

const checkProblemId = requireObjectIdParam('problemId');
const safeUserId = (req) => req.user._id;

// ==========================================
// 1. GET WORKSPACE (Loads code & chat on page load)
// ==========================================
router.get('/:problemId', auth, checkProblemId, async (req, res) => {
    try {

        const workspace = await Workspace.findOne({
            user: safeUserId(req), 
            problem: req.params.problemId
        });

        if (!workspace) {
            return res.json({ code: "", chat: [] });
        }

        res.json(workspace);
    } catch (err) {
        console.error("Error fetching workspace:", err);
        res.status(500).json({ error: "Server Error" });
    }
});

// ==========================================
// 2. SAVE CODE (Triggered by our 1.5s Debounce)
// ==========================================
router.post('/code/:problemId', auth, checkProblemId, async (req, res) => {
    try {
        const { code } = req.body || {};
        if (typeof code !== 'string' || code.length > MAX_CODE_CHARS) {
            return res.status(400).json({ error: `Code must be text up to ${MAX_CODE_CHARS} characters.` });
        }

        const workspace = await Workspace.findOneAndUpdate(
            { user: safeUserId(req), problem: req.params.problemId },
            { $set: { code } },
            { returnDocument: 'after', upsert: true } // 🌟 FIX: Updated to silence Mongoose warnings
        );

        res.json({ success: true, workspace });
    } catch (err) {
        console.error("Error saving code:", err);
        res.status(500).json({ error: "Server Error" });
    }
});

// ==========================================
// 3. SAVE CHAT (Triggered every time a message is sent)
// ==========================================
router.post('/chat/:problemId', auth, checkProblemId, async (req, res) => {
    try {
        const { chat } = req.body || {};
        const validChat = Array.isArray(chat)
            && chat.length <= MAX_CHAT_MESSAGES
            && chat.every((m) => m && CHAT_ROLES.has(m.role)
                && typeof m.content === 'string' && m.content.length <= MAX_MESSAGE_CHARS);
        if (!validChat) {
            return res.status(400).json({ error: 'Chat must be a list of up to 100 messages with a valid role and text.' });
        }
        const cleanChat = chat.map(({ role, content }) => ({ role, content }));

        const workspace = await Workspace.findOneAndUpdate(
            { user: safeUserId(req), problem: req.params.problemId },
            { $set: { chat: cleanChat } },
            { returnDocument: 'after', upsert: true } // 🌟 FIX: Updated to silence Mongoose warnings
        );

        res.json({ success: true, workspace });
    } catch (err) {
        console.error("Error saving chat:", err);
        res.status(500).json({ error: "Server Error" });
    }
});

module.exports = router;