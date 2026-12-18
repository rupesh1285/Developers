// Small input helpers shared by the routes. Every value that reaches MongoDB or a
// Date calculation from a request goes through one of these first.

const OBJECT_ID = /^[0-9a-fA-F]{24}$/;

const isObjectId = (value) => typeof value === 'string' && OBJECT_ID.test(value);

// Express middleware: 400 instead of a Mongoose CastError (500) for malformed ids
const requireObjectIdParam = (name) => (req, res, next) => {
    if (!isObjectId(req.params[name])) {
        return res.status(400).json({ message: `Invalid ${name}.` });
    }
    next();
};

// Minutes from UTC sent by the browser (Date#getTimezoneOffset). Real offsets are
// within -14h..+12h; anything else (or NaN) would make toISOString() throw.
const clientOffsetMinutes = (req) => {
    const raw = Number.parseInt(req.headers['timezone-offset'], 10);
    return Number.isFinite(raw) && raw >= -840 && raw <= 720 ? raw : 0;
};

module.exports = { isObjectId, requireObjectIdParam, clientOffsetMinutes };
