import { Order } from '../src/models/index.js';
import { connectDatabase, sequelize } from '../src/config/database.js';
import { Op } from 'sequelize';

async function cleanup() {
  try {
    await connectDatabase();
    
    // Find and delete orders with the specific test note
    const count = await Order.destroy({
      where: {
        reason: {
          [Op.or]: [
            { [Op.like]: '%Annual General Meeting%' },
            { [Op.like]: '%Guest hospitality booking%' }
          ]
        }
      }
    });

    console.log(`Successfully deleted ${count} test orders.`);
  } catch (error) {
    console.error('Cleanup failed:', error.message);
    process.exitCode = 1;
  } finally {
    await sequelize.close();
  }
}

await cleanup();
