import db from '../../shared/db.ts'
import { DatabaseSeeder, PRODUCTION_DATABASE } from './seeder.ts'

const database = process.env.DB_NAME

if (!database) {
  console.error('DB_NAME is not configured. Set it in server/.env before seeding.')
  process.exit(1)
}

if (database === PRODUCTION_DATABASE && process.env.SEED_ALLOW_PRODUCTION !== 'yes') {
  console.error(
    `Refusing to seed the production database "${PRODUCTION_DATABASE}". Set SEED_ALLOW_PRODUCTION=yes to override.`
  )
  process.exit(1)
}

async function run() {
  console.log(`Seeding target database: ${database}`)
  const seeder = new DatabaseSeeder(db, {
    allowProduction: process.env.SEED_ALLOW_PRODUCTION === 'yes'
  })
  const summary = await seeder.seed()
  for (const section of summary.sections) {
    console.log(`${section.section}: ${section.inserted} inserted`)
  }
  console.log(`Done. ${summary.totalInserted} rows inserted into ${summary.database}.`)
}

run()
  .catch(err => {
    console.error(err instanceof Error ? err.message : err)
    process.exitCode = 1
  })
  .finally(() => db.end())
