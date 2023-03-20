//@ts-nocheck
import { task } from "hardhat/config";
import { TaskArguments } from "hardhat/types";

task("verify2").setAction(async function (taskArguments: TaskArguments, hre) {
  const address = "0x39d8b81cac073aba292297f55c8e43666115b787";
  await hre.tenderly.verify({
    address,
    name: "ConcentratedLiquidityPool",
    libraries: {
      SwapExcecuter: "0xC3b8475ec01efEBc2290744f2e348f3e43402ACd",
      Validators: "0x228c6Ad8a491A99f5Cd16F86Cf9ad789DDFC8f1C",
      DyDxMath: "0x990A787b02af5ac5A0c13bc10d910d83315810b9",
      Ticks: "0xd29c4fE35B12eDe54eD8DCDbA3FFd96658fB992c",
      TickMath: "0x67a265048F6E72AE2d2e1aB92b5eb6A000a6DD5f",
      FeeHandler: "0x8A1AEbB294a861ed5Be23eE9AD6328534e1cFC28",
    },
  });
});

task("verify4").setAction(async function (taskArguments: TaskArguments, hre) {
  const address = "0x875A5B78F98519e3B81Cd80dceAd5afE7bb54586";
  await hre.tenderly.verify({
    address,
    name: "ConcentratedPoolDeployer",
    libraries: {
      SwapExcecuter: "0xC3b8475ec01efEBc2290744f2e348f3e43402ACd",
      Validators: "0x228c6Ad8a491A99f5Cd16F86Cf9ad789DDFC8f1C",
      DyDxMath: "0x990A787b02af5ac5A0c13bc10d910d83315810b9",
      Ticks: "0xd29c4fE35B12eDe54eD8DCDbA3FFd96658fB992c",
      TickMath: "0x67a265048F6E72AE2d2e1aB92b5eb6A000a6DD5f",
      FeeHandler: "0x8A1AEbB294a861ed5Be23eE9AD6328534e1cFC28",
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
task("verify5").setAction(async function (taskArguments: TaskArguments, hre) {
  const address = "0x1C847F3b878F8C6697B82e570aeA5b411d9c4aB5";
  await hre.tenderly.verify({
    address,
    name: "QuoterV2",
    libraries: {
      PoolHelper: "0xE481Bbfc4fDB4C321526d92F8150CAeE7a0fCDe3",
    },
  });
});

task("verify6").setAction(async function (taskArguments: TaskArguments, hre) {
  const address = "0x4F81508f369F710497aBA709F4EDB74AB1dBf177";
  await hre.tenderly.verify({
    address,
    name: "MixedRouteQuoterV1",
    libraries: {
      PoolHelper: "0xE481Bbfc4fDB4C321526d92F8150CAeE7a0fCDe3",
    },
  });
});
