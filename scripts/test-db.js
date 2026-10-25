const dns = require("node:dns");
dns.setServers(["1.1.1.1", "8.8.8.8"]);

require("dotenv").config();
const mongoose = require("mongoose");
const Device = require("../models/Device");

async function testDatabase() {
  try {
    await mongoose.connect(process.env.MONGODB_URI);

    console.log("✅ MongoDB connected!");

    const testId = `test-${Date.now()}`;

    // Create a temporary test device
    const device = await Device.create({
      deviceName: "PhoneKey Test Device",
      deviceType: "android",
      pairingId: testId,
    });

    console.log("✅ Device saved successfully!");

    // Retrieve the saved device
    const savedDevice = await Device.findOne({
      pairingId: testId,
    });

    console.log("✅ Device retrieved successfully!");
    console.log({
      deviceName: savedDevice.deviceName,
      deviceType: savedDevice.deviceType,
      pairingId: savedDevice.pairingId,
    });

    // Delete only the temporary test record
    await Device.deleteOne({ _id: device._id });

    console.log("✅ Temporary test record deleted!");
  } catch (error) {
    console.error("❌ Database test failed:", error.message);
    process.exitCode = 1;
  } finally {
    await mongoose.disconnect();
  }
}

testDatabase();