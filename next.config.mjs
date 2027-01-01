import { paths } from "./app/routes.mjs";

export default {
  allowedDevOrigins: ["192.168.1.169"],
  async redirects() {
    return [
      {
        source: "/inventory-refresh",
        destination: "/catalogue",
        permanent: false,
      },
    ];
  },
  async rewrites() {
    return [
      ...paths.slice(1),
      "/catalogue/:kind(sets|parts|minifigures|colours)/:id",
    ].map((source) => ({ source, destination: "/" }));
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
