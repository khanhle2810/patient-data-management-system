const hre = require("hardhat");

async function main() {
  const c = await hre.ethers.deployContract("PatientRecords");
  await c.waitForDeployment();
  console.log("Contract address:", await c.getAddress());
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});