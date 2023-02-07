//@ts-nocheck
import { task } from "hardhat/config";
import { TaskArguments } from "hardhat/types";

task("verify2").setAction(async function (taskArguments: TaskArguments, hre) {
  const address = "0x276f8cf73edeb658c1fce55ab0e958fa74948d32";
  await hre.tenderly.verify({
    address,
    name: "ConcentratedLiquidityPool",
    libraries: {
      SwapExcecuter: "0x7b50F6290391D97eAE03C7bD04200e5DdC412305",
      Validators: "0x23fE8a985D8707f9692305820c6cFCd2AE005f78",
      DyDxMath: "0xeb56fe80b7db378fc53631744b1136e5c3af64ca",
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
