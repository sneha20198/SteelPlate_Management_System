import { sequelize } from '../config/database.js';

async function run() {
  try {
    try {
      await sequelize.query("ALTER TABLE Orders ADD COLUMN paidAmount DECIMAL(10,2) NOT NULL DEFAULT 0");
      console.log("Added paidAmount");
    } catch (e) {
      console.log(e.message);
      // 1060 is "Duplicate column name", which is expected on a rerun
      if (e.original?.errno !== 1060) process.exitCode = 1;
    }

    try {
      await sequelize.query("ALTER TABLE Orders ADD COLUMN pendingAmount DECIMAL(10,2) NOT NULL DEFAULT 0");
      console.log("Added pendingAmount");
    } catch (e) {
      console.log(e.message);
      if (e.original?.errno !== 1060) process.exitCode = 1;
    }

    try {
      await sequelize.query("ALTER TABLE Orders MODIFY COLUMN paymentStatus ENUM('pending', 'paid', 'due', 'completed') DEFAULT 'pending'");
      console.log("Altered paymentStatus enum");
    } catch (e) {
      console.log(e.message);
      process.exitCode = 1;
    }
  } finally {
    await sequelize.close();
  }
}

await run();
