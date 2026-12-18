const express = require('express');
const router = express.Router();
const { runCode, normalizeLanguage } = require('../services/codeRunner');

const MAX_CODE_CHARS = 64000;
const MAX_INPUT_CHARS = 64000;
const protect = require('../middleware/authMiddleware');

// POST /api/run
// Route to execute code
router.post('/', protect, async (req, res) => {
    try {
        const { language, code, input } = req.body || {};

        // Basic validation
        if (typeof language !== "string" || typeof code !== "string" || !code.trim()) {
            return res.status(400).json({
                success: false,
                error: "Language and code are required fields."
            });
        }
        if (code.length > MAX_CODE_CHARS || (input && String(input).length > MAX_INPUT_CHARS)) {
            return res.status(413).json({
                success: false,
                error: `Code must be under ${MAX_CODE_CHARS / 1000} KB and input under ${MAX_INPUT_CHARS / 1000} KB.`
            });
        }
        if (!normalizeLanguage(language)) {
            return res.status(400).json({
                success: false,
                error: `Language '${language}' is not supported yet.`
            });
        }

        // Call our multi-language execution service
        const result = await runCode(language, code, input);

        return res.status(200).json(result);

    } catch (error) {
        console.error("Error in code runner route:", error);
        return res.status(500).json({
            success: false,
            error: "Internal Server Error executing code."
        });
    }
});

module.exports = router;
