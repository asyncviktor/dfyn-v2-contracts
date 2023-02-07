//@ts-nocheck
import { task } from "hardhat/config";
import { TaskArguments } from "hardhat/types";

task("verify2").setAction(async function (taskArguments: TaskArguments, hre) {
  const address = "0x20F200c65bDD173Df64a528e28F77F06ebDE61D9";
  await hre.tenderly.verify({
    address,
    name: "ConcentratedPoolDeployer",
    libraries: {
      SwapExcecuter: "0x7b50F6290391D97eAE03C7bD04200e5DdC412305",
      Validators: "0x23fE8a985D8707f9692305820c6cFCd2AE005f78",
      DyDxMath: "0x06262375Ec3b8D199052e48444884B9B18BB57e9",
      Ticks: "0xd52A1a185A4704339d57edd59CF7282fDBa5822c",
    },
  });
});

task("verify3").setAction(async function (taskArguments: TaskArguments, hre) {
  const address = "0x7b50F6290391D97eAE03C7bD04200e5DdC412305";
  await hre.tenderly.verify({
    address,
    name: "SwapExcecuter",
    libraries: {
      Ticks: "0xd52A1a185A4704339d57edd59CF7282fDBa5822c",
    },
  });
});
