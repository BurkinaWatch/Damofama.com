import passport from "passport";
import { Strategy as LocalStrategy } from "passport-local";
import type { Express } from "express";
import session from "express-session";
import connectPg from "connect-pg-simple";
import { randomBytes } from "node:crypto";
import { pool } from "./db";
import { storage } from "./storage";
import type { User as SelectUser } from "@shared/schema";
import { verifyPassword } from "./password";

const PostgresSessionStore = connectPg(session);
const invalidCredentialsMessage = "Invalid username or password";

export function setupAuth(app: Express) {
  const isProduction = app.get("env") === "production";
  if (isProduction && !process.env.SESSION_SECRET) {
    throw new Error("SESSION_SECRET must be configured before production authentication starts.");
  }

  const sessionSettings: session.SessionOptions = {
    secret: process.env.SESSION_SECRET || randomBytes(32).toString("hex"),
    resave: false,
    saveUninitialized: false,
    cookie: {
      sameSite: "lax",
      httpOnly: true,
    },
    store: new PostgresSessionStore({
      pool,
      createTableIfMissing: true,
    }),
  };

  if (isProduction) {
    app.set("trust proxy", 1);
    sessionSettings.cookie = {
      secure: true,
      sameSite: "lax",
      httpOnly: true,
    };
  }

  app.use(session(sessionSettings));
  app.use(passport.initialize());
  app.use(passport.session());

  passport.use(
    new LocalStrategy(async (username, password, done) => {
      try {
        const user = await storage.getUserByUsername(username);
        if (!user || !(await verifyPassword(password, user.password))) {
          return done(null, false, { message: invalidCredentialsMessage });
        }
        return done(null, user);
      } catch (error) {
        return done(error);
      }
    }),
  );

  passport.serializeUser((user: any, done) => {
    done(null, user.id);
  });

  passport.deserializeUser(async (id: number, done) => {
    try {
      const user = await storage.getUser(id);
      done(null, user);
    } catch (error) {
      done(error);
    }
  });

  app.post("/api/login", (req, res, next) => {
    passport.authenticate("local", (err: any, user: any) => {
      if (err) {
        return next(err);
      }
      if (!user) {
        return res.status(401).json({ message: invalidCredentialsMessage });
      }
      req.logIn(user, (err) => {
        if (err) {
          return next(err);
        }
        return res.json(toPublicUser(user as SelectUser));
      });
    })(req, res, next);
  });

  app.post("/api/logout", (req, res, next) => {
    req.logout((err) => {
      if (err) {
        return next(err);
      }
      res.json({ message: "Logged out successfully" });
    });
  });

  app.get("/api/user", (req, res) => {
    if (req.isAuthenticated()) {
      res.json(toPublicUser(req.user as SelectUser));
    } else {
      res.status(401).json({ message: "Unauthorized" });
    }
  });
}

function toPublicUser(user: SelectUser) {
  return {
    id: user.id,
    username: user.username,
    role: user.role,
    createdAt: user.createdAt,
  };
}
