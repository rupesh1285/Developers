const express = require("express");
const bcrypt = require("bcrypt");
const jwt = require("jsonwebtoken");
const passport = require("passport"); // 🌟 Added Passport for OAuth
const User = require("../models/User");
const protect = require("../middleware/authMiddleware"); // 👈 The Bouncer

const router = express.Router();
const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const FRONTEND_URL = process.env.FRONTEND_URL || "http://localhost:5173";

function redirectWithToken(res, user) {
    try {
        if (!process.env.JWT_SECRET) {
            console.error("JWT_SECRET is missing");
            return res.redirect(`${FRONTEND_URL}/signin?error=server_error`);
        }
        const token = jwt.sign({ id: user._id }, process.env.JWT_SECRET, { expiresIn: "7d" });
        // Token goes in the URL fragment, which browsers never send to servers or in Referer headers
        return res.redirect(`${FRONTEND_URL}/problems#token=${encodeURIComponent(token)}`);
    } catch (error) {
        console.error("OAuth JWT sign failed:", error);
        return res.redirect(`${FRONTEND_URL}/signin?error=server_error`);
    }
}

// ================= SIGNUP (Manual) =================
router.post("/signup", async (req, res) => {
    try {
        const { name, email, password, avatar } = req.body || {};

        if (typeof name !== "string" || !name.trim() || name.length > 80) {
            return res.status(400).json({ message: "Please enter your name (up to 80 characters)." });
        }
        if (typeof email !== "string" || !EMAIL_PATTERN.test(email) || email.length > 254) {
            return res.status(400).json({ message: "Please enter a valid email address." });
        }
        if (typeof password !== "string" || password.length < 8 || password.length > 128) {
            return res.status(400).json({ message: "Password must be 8 to 128 characters long." });
        }

        const existingUser = await User.findOne({ email });
        if (existingUser) {
            return res.status(400).json({ message: "User already exists" });
        }

        const hashedPassword = await bcrypt.hash(password, 10);

        const newUser = new User({
            name,
            email,
            password: hashedPassword,
            avatar: avatar || "" 
        });

        await newUser.save();

        const token = jwt.sign(
            { id: newUser._id },
            process.env.JWT_SECRET, 
            { expiresIn: "7d" } 
        );

        res.status(201).json({
            message: "User registered successfully",
            token
        });

    } catch (error) {
        res.status(500).json({ message: "Server error during signup" });
    }
});

// ================= LOGIN (Manual) =================
router.post("/login", async (req, res) => {
    try {
        const { email, password } = req.body || {};
        if (typeof email !== "string" || typeof password !== "string") {
            return res.status(400).json({ message: "Email and password are required." });
        }

        // One generic message for every failure, so the response never reveals whether an account exists
        const user = await User.findOne({ email });
        const isMatch = user && user.password ? await bcrypt.compare(password, user.password) : false;
        if (!isMatch) {
            return res.status(400).json({ message: "Invalid email or password. If you signed up with Google or GitHub, use that button." });
        }

        const token = jwt.sign(
            { id: user._id },
            process.env.JWT_SECRET, 
            { expiresIn: "7d" }
        );

        res.json({
            message: "Login successful",
            token
        });

    } catch (error) {
        res.status(500).json({ message: "Server error during login" });
    }
});

// ================= GOOGLE OAUTH =================
// 1. React button sends user here
router.get("/google", passport.authenticate("google", { scope: ["profile", "email"], session: false }));

// 2. Google sends user back here
router.get("/google/callback", (req, res, next) => {
    passport.authenticate("google", { session: false }, (err, user, info) => {
        if (err) {
            console.error("Google OAuth Error:", err);
            return res.redirect(`${FRONTEND_URL}/signin?error=oauth_failed`);
        }
        if (!user) {
            console.error("Google OAuth: No user returned", info);
            return res.redirect(`${FRONTEND_URL}/signin?error=no_user`);
        }
        return redirectWithToken(res, user);
    })(req, res, next);
});

// ================= GITHUB OAUTH =================
// 1. React button sends user here
router.get("/github", passport.authenticate("github", { scope: ["user:email"], session: false }));

// 2. GitHub sends user back here
router.get("/github/callback", (req, res, next) => {
    passport.authenticate("github", { session: false }, (err, user, info) => {
        if (err) {
            console.error("GitHub OAuth Error:", err);
            return res.redirect(`${FRONTEND_URL}/signin?error=oauth_failed`);
        }
        if (!user) {
            console.error("GitHub OAuth: No user returned", info);
            return res.redirect(`${FRONTEND_URL}/signin?error=no_user`);
        }
        return redirectWithToken(res, user);
    })(req, res, next);
});

// ================= GET PROFILE =================
router.get("/profile", protect, async (req, res) => {
    try {
        res.json(req.user);
    } catch (error) {
        res.status(500).json({ message: "Server error fetching profile" });
    }
});

// ================= SAVE CLOUD NOTES =================
router.put("/notes", protect, async (req, res) => {
    try {
        const user = await User.findById(req.user._id);
        if (!user) return res.status(404).json({ message: "User not found" });

        const notes = (req.body || {}).notes;
        if (typeof notes !== "string" || notes.length > 50000) {
            return res.status(400).json({ message: "Notes must be text up to 50,000 characters." });
        }
        user.notes = notes;
        await user.save();
        
        res.json({ message: "Notes saved to cloud" });
    } catch (error) {
        res.status(500).json({ message: "Server error saving notes" });
    }
});

module.exports = router;