import { paths } from "./app/routes.mjs";

export default {
  async rewrites() {
    return paths.slice(1).map((source) => ({ source, destination: "/" }));
  },
  devIndicators: false,
  serverExternalPackages: [
    "knex",
    "better-sqlite3",
    "pg",
    "mysql2",
    "nodemailer",
  ],
  experimental: { cpus: 2 },
};
