require("dotenv").config();
const express = require("express");
const cors = require("cors");

const accountRoutes = require("./routes/account.routes");
const eksRoutes = require("./routes/eks.routes");
const environmentRoutes = require("./routes/environment.routes");
const jenkinsRoutes = require("./routes/jenkins.routes");
const app = express();
const PORT = 3000;

app.use(cors());
app.use(express.json());

// Health check
app.get("/health", (req, res) => {
  res.json({
    success: true,
    message: "Cloud Provisioner backend is running"
  });
});

// AWS account APIs
app.use("/api/accounts", accountRoutes);
app.use("/api/eks", eksRoutes);
app.use("/api/environments", environmentRoutes);app.use("/api/jenkins", jenkinsRoutes);
app.listen(PORT, "0.0.0.0", () => {
  console.log(`Cloud Provisioner backend running on port ${PORT}`);
});

