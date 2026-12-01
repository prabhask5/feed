// The database: SQL migrations embedded in a module, and the runner that applies them.
export {
  fullMigrationSql,
  LATEST_SCHEMA_VERSION,
  MIGRATIONS,
  pendingMigrations,
  type Migration,
} from "./migrations.ts";
export { connect, runMigrations, type MigrationProgress, type MigrationResult } from "./runner.ts";
