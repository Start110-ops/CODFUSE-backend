const mongoose = require("mongoose");
require("dotenv").config();

const connectToDatabase = async () => {
    try {
        await mongoose.connect(process.env.MONGODB_URI, {
            useNewUrlParser: true,
            useUnifiedTopology: true,
        });
        console.log("Connected to MongoDB successfully");
    } catch (error) {
        console.error("Failed to connect to MongoDB:", error);
        console.error("MongoDB URI:", process.env.MONGODB_URI ? "Set" : "Not set");
        process.exit(1); // Exit if database connection fails
    }
};

module.exports = connectToDatabase;