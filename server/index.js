require("dotenv").config({ path: require("path").join(__dirname, ".env") });
const { dedupeProgress, migrationStatus } = require("./migrations/dedupeProgress");
const { mergeDuplicateProblems } = require("./migrations/mergeDuplicateProblems");
const { removeBenchAccounts, benchStatus } = require("./migrations/removeBenchAccounts");
const crypto = require("crypto");
const express = require("express");
const mongoose = require("mongoose");
const passport = require("passport");
const GoogleStrategy = require("passport-google-oauth20").Strategy;
const GitHubStrategy = require("passport-github2").Strategy;
const jwt = require("jsonwebtoken");
const bcrypt = require("bcrypt");
const cors = require("cors"); // 🌟 ADDED: CORS for security
const helmet = require("helmet");
const { rateLimit } = require("express-rate-limit");

const progressRoutes = require("./routes/progressRoutes");
const problemRoutes = require("./routes/problemRoutes");
const authRoutes = require("./routes/authRoutes");
const runRoutes = require("./routes/runRoutes");
const protect = require("./middleware/authMiddleware");

const User = require("./models/User"); 

const app = express();

// Render sits behind a proxy; needed so OAuth callback URLs stay https
app.set("trust proxy", 1);

// 🌟 ADDED: CORS Configuration (Allows your React frontend to talk to this backend)
// It uses an environment variable, falling back to localhost for local testing
const FRONTEND_URL = process.env.FRONTEND_URL || "http://localhost:5173";
const BACKEND_URL = (process.env.BACKEND_URL || "http://localhost:5000").replace(/\/$/, "");

async function hashOAuthPassword() {
  return bcrypt.hash(crypto.randomUUID(), 10);
}

const corsOrigins = [
  FRONTEND_URL,
  "http://localhost:5173",
  "https://finalist-v1.vercel.app"
].filter((origin, index, arr) => origin && arr.indexOf(origin) === index);

const mongoStates = ["disconnected", "connected", "connecting", "disconnecting"];

// Before every route, so the browser can read /api/health too
app.use(cors({
  origin: corsOrigins,
  credentials: true
}));

app.use(helmet());

// 🌟 THE PULSE ENDPOINT: Keeps Render awake without touching MongoDB
app.get('/api/health', (req, res) => {
    res.status(200).json({
        status: 'alive',
        mongo: mongoStates[mongoose.connection.readyState] || "unknown",
        progressIndex: migrationStatus.uniqueIndex,
        benchCleanup: benchStatus,
        commit: (process.env.RENDER_GIT_COMMIT || 'local').slice(0, 7),
        time: new Date().toISOString()
    });
});

app.get('/', (req, res) => {
    // This line will make it show up in the Render logs!
    console.log(`[${new Date().toISOString()}] ⚡ Ping received! Keeping server awake.`); 
    
    res.status(200).send('Finalist API Server Running');
});
app.use(express.json({ limit: "200kb" }));

// Rate limits: the code runner and the AI tutor are expensive, and login/signup
// must not be brute-forceable. Limits are per client IP (trust proxy is set above).
const limiter = (windowMinutes, limit, message) => rateLimit({
  windowMs: windowMinutes * 60 * 1000,
  limit,
  standardHeaders: "draft-8",
  legacyHeaders: false,
  message: { success: false, error: message, message },
});
// Baseline for every API route, so no endpoint can be hammered without limit
app.use("/api", limiter(1, 300, "Too many requests. Please slow down."));
app.use("/api/run", limiter(1, 20, "Too many code runs. Please wait a minute and try again."));
const submitLimiter = limiter(1, 10, "Too many submissions. Please wait a minute and try again.");
app.use("/api/submit", (req, res, next) => (req.method === "POST" ? submitLimiter(req, res, next) : next()));
app.use("/api/ai", limiter(1, 10, "Too many AI tutor requests. Please wait a minute and try again."));
app.use(["/api/auth/login", "/api/auth/signup"], limiter(15, 20, "Too many attempts. Please try again in 15 minutes."));

app.use('/api/workspace', require('./routes/workspaceRoutes'));
app.use('/api/ai', require('./routes/aiRoutes'));

// ==========================================
// 🚀 OAUTH (Google + GitHub)
// ==========================================
// Accounts are matched by email only when the provider says that email is verified.
// If a password account with that email was never verified (anyone can sign up with any
// email), the verified OAuth owner takes it over and the unproven password is replaced,
// which blocks "pre-hijacking" an account before its real owner arrives.
async function findOrCreateOAuthUser({ email, name, avatar }) {
  let user = await User.findOne({ email });
  if (!user) {
    return User.create({ name, email, password: await hashOAuthPassword(), avatar, emailVerified: true });
  }
  let changed = false;
  if (!user.emailVerified) {
    user.emailVerified = true;
    user.password = await hashOAuthPassword();
    changed = true;
  }
  if (avatar && user.avatar !== avatar) {
    user.avatar = avatar;
    changed = true;
  }
  if (changed) await user.save();
  return user;
}

const firstPhoto = (profile) => (profile.photos && profile.photos.length > 0 ? profile.photos[0].value : "");

passport.use(new GoogleStrategy({
    clientID: process.env.GOOGLE_CLIENT_ID,
    clientSecret: process.env.GOOGLE_CLIENT_SECRET,
    callbackURL: `${BACKEND_URL}/api/auth/google/callback`
  },
  async (accessToken, refreshToken, profile, done) => {
    try {
      const primary = profile.emails && profile.emails[0];
      if (!primary || !primary.value || primary.verified === false) {
        return done(new Error("Google did not return a verified email"), null);
      }
      const email = primary.value.toLowerCase();
      const user = await findOrCreateOAuthUser({
        email,
        name: profile.displayName || email.split("@")[0],
        avatar: firstPhoto(profile),
      });
      return done(null, user);
    } catch (error) {
      console.error("Google verify callback failed:", error);
      return done(error, null);
    }
  }
));

passport.use(new GitHubStrategy({
    clientID: process.env.GITHUB_CLIENT_ID,
    clientSecret: process.env.GITHUB_CLIENT_SECRET,
    callbackURL: `${BACKEND_URL}/api/auth/github/callback`,
    allRawEmails: true // gives each email's `primary` and `verified` flags
  },
  async (accessToken, refreshToken, profile, done) => {
    try {
      const emails = profile.emails || [];
      const verified = emails.find((e) => e.primary && e.verified) || emails.find((e) => e.verified);
      // No verified email: use a per-account placeholder that can never match someone else
      const email = verified
        ? verified.value.toLowerCase()
        : `${profile.id}+${profile.username}@users.noreply.github.com`;
      const user = await findOrCreateOAuthUser({
        email,
        name: profile.displayName || profile.username || email.split("@")[0],
        avatar: firstPhoto(profile),
      });
      return done(null, user);
    } catch (error) {
      console.error("GitHub verify callback failed:", error);
      return done(error, null);
    }
  }
));

app.use(passport.initialize());

// ==========================================

app.use("/api/auth", authRoutes);
app.use("/api/problems", problemRoutes);
app.use("/api/progress", progressRoutes);
app.use("/api/run", runRoutes);
app.use("/api/submit", require("./routes/submitRoutes"));

async function connectDB() {
  if (!process.env.MONGO_URI) {
    console.error("MONGO_URI is missing. Google login and all DB routes will fail.");
    return;
  }

  const uriKind = process.env.MONGO_URI.startsWith("mongodb+srv://")
    ? "mongodb+srv"
    : process.env.MONGO_URI.startsWith("mongodb://")
      ? "mongodb"
      : "invalid";
  console.log(`Mongo URI loaded (${uriKind}), length=${process.env.MONGO_URI.length}`);

  const tryConnect = async () => {
    if (mongoose.connection.readyState === 1 || mongoose.connection.readyState === 2) return;
    try {
      await mongoose.connect(process.env.MONGO_URI, {
        serverSelectionTimeoutMS: 8000
      });
      console.log("MongoDB Connected");
      if (!migrationStatus.checked) {
        dedupeProgress()
          .then(mergeDuplicateProblems)
          .then(removeBenchAccounts)
          .catch((e) => console.error("[migration] failed:", e.message));
      }
    } catch (err) {
      console.error("MongoDB connection failed:", err.message);
    }
  };

  await tryConnect();
  setInterval(tryConnect, 15000);
}

mongoose.connection.on("disconnected", () => {
  console.error("MongoDB disconnected");
});
mongoose.connection.on("error", (err) => {
  console.error("MongoDB error:", err.message);
});

// Only connect and listen when started directly (tests import the app without side effects)
if (require.main === module) connectDB();

app.get("/api/protected", protect, (req, res) => {
  res.json({
    message: "Protected route accessed",
    user: req.user
  });
});

// Unknown API routes get JSON, not Express's HTML page
app.use("/api", (req, res) => {
  res.status(404).json({ message: "Route not found" });
});

// Central error handler: never send stack traces or internal messages to clients
app.use((err, req, res, next) => {
  if (res.headersSent) return next(err);

  // Client mistakes raised by body-parser (bad JSON, payload too large, ...)
  const status = err.status || err.statusCode;
  if (status >= 400 && status < 500) {
    const message = err.type === "entity.too.large" ? "Request body is too large." : "Malformed request.";
    return res.status(status).json({ message });
  }

  console.error("Unhandled error:", err);
  // OAuth callbacks are browser navigations: send the user back to sign-in, not a JSON page
  if (req.method === "GET" && /^\/api\/auth\/(google|github)/.test(req.path)) {
    return res.redirect(`${FRONTEND_URL}/signin?error=server_error`);
  }
  res.status(500).json({ message: "Internal server error" });
});

// 🌟 FIX: Dynamic Port allocation for Render
const PORT = process.env.PORT || 5000;
if (require.main === module) {
  app.listen(PORT, () => {
    console.log(`Server running on port ${PORT}`);
  });
}

module.exports = app;