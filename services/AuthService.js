const crypto = require("node:crypto");
const CONFIG = require("../static/config");

class AuthService {
  constructor(password, adminPassword, sessionSecret) {
    if (!password || !adminPassword || !sessionSecret) {
      throw new Error("AuthService requires user password, admin password, and session secret.");
    }
    this.passwordDigest = crypto.createHash("sha256").update(password).digest();
    this.adminPasswordDigest = crypto.createHash("sha256").update(adminPassword).digest();
    this.sessionSecret = sessionSecret;
  }

  authenticatePassword(password) {
    if (typeof password !== "string") return null;
    const digest = crypto.createHash("sha256").update(password).digest();
    const isAdmin = crypto.timingSafeEqual(this.adminPasswordDigest, digest);
    const isUser = crypto.timingSafeEqual(this.passwordDigest, digest);
    if (isAdmin) return "admin";
    if (isUser) return "user";
    return null;
  }

  verifyPassword(password) {
    return this.authenticatePassword(password) !== null;
  }

  createSessionCookie(role, isSecure = false) {
    if (role !== "user" && role !== "admin") throw new Error("A valid session role is required.");
    const payload = Buffer.from(JSON.stringify({
      role,
      expiresAt: Date.now() + CONFIG.sessionDurationMs
    })).toString("base64url");
    const signature = this.sign(payload);
    const secureAttribute = isSecure ? "; Secure" : "";
    return `${CONFIG.sessionCookieName}=${payload}.${signature}; HttpOnly; SameSite=Strict; Path=/; Max-Age=${CONFIG.sessionDurationMs / 1000}${secureAttribute}`;
  }

  clearSessionCookie(isSecure = false) {
    const secureAttribute = isSecure ? "; Secure" : "";
    return `${CONFIG.sessionCookieName}=; HttpOnly; SameSite=Strict; Path=/; Max-Age=0${secureAttribute}`;
  }

  getRole(cookieHeader = "") {
    const token = cookieHeader.split(";").map((part) => part.trim()).find((part) => part.startsWith(`${CONFIG.sessionCookieName}=`))?.slice(CONFIG.sessionCookieName.length + 1);
    if (!token) return null;

    const [payload, signature] = token.split(".");
    if (!payload || !signature) return null;
    const expectedSignature = Buffer.from(this.sign(payload));
    const actualSignature = Buffer.from(signature);
    if (actualSignature.length !== expectedSignature.length || !crypto.timingSafeEqual(actualSignature, expectedSignature)) {
      return null;
    }

    try {
      const session = JSON.parse(Buffer.from(payload, "base64url").toString("utf8"));
      if (!Number.isFinite(session.expiresAt) || session.expiresAt <= Date.now()) return null;
      return session.role === "user" || session.role === "admin" ? session.role : null;
    } catch {
      return null;
    }
  }

  isAuthenticated(cookieHeader = "") {
    return this.getRole(cookieHeader) !== null;
  }

  sign(payload) {
    return crypto.createHmac("sha256", this.sessionSecret).update(payload).digest("base64url");
  }
}

module.exports = AuthService;
