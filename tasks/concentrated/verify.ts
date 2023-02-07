//@ts-nocheck
import { task } from "hardhat/config";
import { TaskArguments } from "hardhat/types";

task("verify2").setAction(async function (taskArguments: TaskArguments, hre) {
  const address = "0x20F200c65bDD173Df64a528e28F77F06ebDE61D9";
  await hre.tenderly.verify({
    address,
    name: "ConcentratedPoolDeployer",
  });
});
