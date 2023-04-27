import { subtask, task } from "hardhat/config";
import { keccak256 } from "@ethersproject/solidity";
import { TaskArguments } from "hardhat/types";
import { BigNumber } from "@ethersproject/bignumber";
import { getSqrtX96FromPrice, nearestValidTick, getBigNumber } from "../utils/math";
import { ethers, network } from "hardhat";
import fs = require("fs");

let contractDetails = {};
const fileName = "../../contractdetail.json";
let deployedContracts = require(fileName);

const weth = "0x0d500B1d8E8eF31E21C99d1Db9A6444d3ADf1270";

task("deploycontracts").setAction(async function (taskArguments: TaskArguments, hre) {
  const chainId = await hre.getChainId();
  console.log("----------------------Deploying Weth:----------------------");
  const wethContract = await hre.ethers.getContractFactory("WETH9");
  const weth = await wethContract.deploy();
  await weth.deployed();
  console.log("Deployed at", weth.address);

  console.log("----------------------Deploying vault----------------------");
  const vaultContract = await hre.ethers.getContractFactory("Vault");
  const vault = await vaultContract.deploy(weth.address);
  await vault.deployed();
  console.log("vault deployed at", vault.address);

  console.log("----------------------Deploying MasterDeployer--------------");
  const masterDeployerContract = await hre.ethers.getContractFactory("MasterDeployer");
  const barFee = 50;
  const limitOrderFee = 0;
  const vaultAdress = vault.address;
  const barFeeTo = "0x02475766C533ADfb391c06a469Ea4190F4f9b00b";
  const masterDeployer = await masterDeployerContract.deploy(barFee, barFeeTo, vaultAdress, limitOrderFee);
  await masterDeployer.deployed();
  console.log("MasterDeployer deployed at", masterDeployer.address);

  console.log("---------------------Deploying dydx-------------------------");
  const dydxContract = await hre.ethers.getContractFactory("DyDxMath");
  const dydx = await dydxContract.deploy();
  await dydx.deployed();
  console.log("Dydx deployed at", dydx.address);

  console.log("---------------------Deploying ticks------------------------");
  const ticksContract = await hre.ethers.getContractFactory("Ticks");
  const ticks = await ticksContract.deploy();
  await ticks.deployed();
  console.log("Ticks deployed at", ticks.address);

  console.log("---------------------Deploying Swap Executer-------------------------");
  const swapExcecuterContract = await hre.ethers.getContractFactory("SwapExcecuter", {
    libraries: {
      Ticks: ticks.address,
    },
  });
  const swapExcecuter = await swapExcecuterContract.deploy();
  await swapExcecuter.deployed();
  console.log("Swap Excecuter deployed at", swapExcecuter.address);

  console.log("---------------------Deploying Validators-------------------------");
  const validatorsContract = await hre.ethers.getContractFactory("Validators");
  const validators = await validatorsContract.deploy();
  await validators.deployed();
  console.log("Validators deployed at", validators.address);

  console.log("---------------------Deploying Concentrated Pool Deployer-------");
  const ConcentratedPoolDeployerContract = await hre.ethers.getContractFactory("ConcentratedPoolDeployer", {
    libraries: {
      SwapExcecuter: swapExcecuter.address,
      Validators: validators.address,
      DyDxMath: dydx.address,
      Ticks: ticks.address,
    },
  });
  const poolDeployer = await ConcentratedPoolDeployerContract.deploy();
  await poolDeployer.deployed();
  console.log("Pool Deployer deployed at", poolDeployer.address);
  console.log("InitcodeHash:", await poolDeployer.poolInitCode());

  console.log("----------------------Deploying concentrated Pool Manager---------");
  const managerContract = await hre.ethers.getContractFactory("ConcentratedLiquidityPoolManager");
  const manager = await managerContract.deploy(masterDeployer.address, weth.address);
  await manager.deployed();
  console.log("manager deployed at", manager.address);

  console.log("----------------------Deploying limitorder Manager---------");
  const limitOrderManagerContract = await hre.ethers.getContractFactory("LimitOrderManager");
  const limitOrderManager = await limitOrderManagerContract.deploy(masterDeployer.address, weth.address);
  await limitOrderManager.deployed();
  console.log("limitorder manager deployed at", limitOrderManager.address);

  console.log("---------------------Deploying concentrated Pool Factory-------");
  const factoryContract = await hre.ethers.getContractFactory("ConcentratedLiquidityPoolFactory");
  const factory = await factoryContract.deploy(masterDeployer.address, limitOrderManager.address, poolDeployer.address);
  await factory.deployed();
  console.log("factory deployed at", factory.address);

  console.log("----------------------Whitelisting factory--------------------------");
  const masterDeployerInst = await masterDeployerContract.attach(masterDeployer.address);
  await masterDeployerInst.addToWhitelist(factory.address);

  console.log("----------------------Deploying Router-------------------------------");
  const routerContract = await hre.ethers.getContractFactory("DfynRouter");
  const router = await routerContract.deploy(vault.address, masterDeployer.address, weth.address);
  await router.deployed();
  console.log("router deployed at ", router.address);

  console.log("----------------------Deploying TickMath-------------------------------");
  const tickMathContract = await hre.ethers.getContractFactory("TickMathMock");
  const tickMath = await tickMathContract.deploy();
  await tickMath.deployed();
  console.log("tickMath deployed at ", tickMath.address);

  console.log("----------------------Whitelisting Manager Contract On Vault-------------------------------");
  await vault.whitelistMasterContract(manager.address, true);

  console.log("----------------------Whitelisting LimitOrder Manager Contract On Vault-------------------------------");
  await vault.whitelistMasterContract(limitOrderManager.address, true);

  console.log("----------------------Whitelisting Router Contract On Vault-------------------------------");
  await vault.whitelistMasterContract(router.address, true);

  console.log("----------------------Deploying Concentrated Pool Helper-------------------------------");
  const ConcentratedLiquidityPoolHelperContract = await hre.ethers.getContractFactory(
    "ConcentratedLiquidityPoolHelper"
  );
  const concentratedLiquidityPoolHelper = await ConcentratedLiquidityPoolHelperContract.deploy();
  await concentratedLiquidityPoolHelper.deployed();
  console.log("concentratedLiquidityPoolHelper deployed at ", concentratedLiquidityPoolHelper.address);

  console.log("-----------------------Deploying DyDxMathMock ---------------------------------");
  const DyDxMathMockContract = await hre.ethers.getContractFactory("DyDxMathMock");
  const dydxMath = await DyDxMathMockContract.deploy();
  await dydxMath.deployed();
  console.log(" DyDxMathMock deployed at ", dydxMath.address);

  console.log("-----------------------Deploying DfynMathMock ---------------------------------");
  const DfynMathMockContract = await hre.ethers.getContractFactory("DfynMathMock");
  const dfynMathMock = await DfynMathMockContract.deploy();
  await dfynMathMock.deployed();
  console.log(" DfynMathMock deployed at ", dfynMathMock.address);

  contractDetails[chainId] = {
    weth: weth.address,
    vault: vault.address,
    masterDeployer: masterDeployer.address,
    dydx: dydx.address,
    ticks: ticks.address,
    swapExcecuter: swapExcecuter.address,
    validators: validators.address,
    poolDeployer: poolDeployer.address,
    concentratedpoolmanager: manager.address,
    limitOrderManager: limitOrderManager.address,
    factory: factory.address,
    router: router.address,
    tickMath: tickMath.address,
    concentratedLiquidityPoolHelper: concentratedLiquidityPoolHelper.address,
    dydxMath: dydxMath.address,
    dfynMathMock: dfynMathMock.address,
  };
  console.log(contractDetails);
  try {
    fs.writeFileSync("contractdetail.json", JSON.stringify(contractDetails));
  } catch (err) {
    console.log("error", err);
  }
});

task("deploymaincontracts").setAction(async function (taskArguments: TaskArguments, hre) {
  const chainId = await hre.getChainId();
  const weth = "0x0d500B1d8E8eF31E21C99d1Db9A6444d3ADf1270";
  const controller = "0x3f18df1fd80Ed2D33170Ce16cf94c7E463f91111";
  // await hre.run("deployvault", { weth: weth,rescuer:controller});
  // await hre.run("deploymasterdeployer", { weth: weth, protocolfee: "0", limitorderfee: "1000",protocolfeeto:controller });
  // await hre.run("deploydydx", {});
  // await hre.run("deployticks", {});
  // await hre.run("deploytickmath", {});
  // await hre.run("deployswapexcecuter", {});
  // await hre.run("deployfeehandler", {});
  // await hre.run("deployvalidators", {});
  // await hre.run("deploypooldeployer", {});
  // await hre.run("deploypoolmanager", {});
  // await hre.run("limitordermanager", {});
  // await hre.run("deployfactory", {});
  // await hre.run("deployrouter", {});
  // await hre.run("deployconcentratedpoolhelper", {});
  // await hre.run("deploydydxmath", {});
  // await hre.run("deploydfynmath", {});
  // await hre.run("masterdeployerwhitelisting", { contractaddress: deployedContracts[chainId].factory });
  // await hre.run("vaultwhitelisting", { contractaddress: deployedContracts[chainId].poolManager });
  // await hre.run("vaultwhitelisting", { contractaddress: deployedContracts[chainId].limitOrderManager });
  // await hre.run("vaultwhitelisting", { contractaddress: deployedContracts[chainId].router });
  console.log(deployedContracts[chainId]);
});

subtask("deployvault", "deployvault")
  .addParam("weth", "weth address")
  .addParam("rescuer", "rescuer address")
  .setAction(async (taskArgs, hre) => {
    const chainId = await hre.getChainId();
    console.log(chainId);
    console.log("----------------------Deploying vault----------------------");
    const vaultContract = await hre.ethers.getContractFactory("Vault");
    const vault = await vaultContract.deploy(taskArgs.weth, taskArgs.rescuer);
    await vault.deployed();
    console.log("vault deployed at", vault.address);
    if (deployedContracts[chainId]) {
      deployedContracts[chainId].vault = vault.address;
    } else {
      deployedContracts[chainId] = { vault: vault.address };
    }
    try {
      fs.writeFileSync("contractdetail.json", JSON.stringify(deployedContracts));
    } catch (err) {
      console.log("error", err);
    }
  });

subtask("deploymasterdeployer", "deploymasterdeployer")
  .addParam("weth", "weth address")
  .addParam("protocolfee", "protocolFee")
  .addParam("limitorderfee", "limitorderfee")
  .addParam("protocolfeeto", "protocolfeeto address")
  .setAction(async (taskArgs, hre) => {
    deployedContracts = require(fileName);
    const chainId = await hre.getChainId();
    console.log("----------------------Deploying MasterDeployer--------------");
    const masterDeployerContract = await hre.ethers.getContractFactory("MasterDeployer");
    const barFee = taskArgs.protocolfee;
    const limitOrderFee = taskArgs.limitorderfee;
    const vaultAdress = deployedContracts[chainId].vault;
    const barFeeTo = taskArgs.protocolfeeto;
    const masterDeployer = await masterDeployerContract.deploy(barFee, barFeeTo, vaultAdress, limitOrderFee);
    await masterDeployer.deployed();
    console.log("MasterDeployer deployed at", masterDeployer.address);

    if (deployedContracts[chainId]) {
      deployedContracts[chainId].masterDeployer = masterDeployer.address;
    } else {
      deployedContracts[chainId] = { masterDeployer: masterDeployer.address };
    }
    try {
      fs.writeFileSync("contractdetail.json", JSON.stringify(deployedContracts));
    } catch (err) {
      console.log("error", err);
    }
  });

subtask("deploydydx", "dydx").setAction(async (taskArgs, hre) => {
  deployedContracts = require(fileName);
  const chainId = await hre.getChainId();
  console.log("---------------------Deploying dydx-------------------------");
  const dydxContract = await hre.ethers.getContractFactory("DyDxMath");
  const dydx = await dydxContract.deploy();
  await dydx.deployed();
  console.log("Dydx deployed at", dydx.address);
  if (deployedContracts[chainId]) {
    deployedContracts[chainId].dydx = dydx.address;
  } else {
    deployedContracts[chainId] = { dydx: dydx.address };
  }
  try {
    fs.writeFileSync("contractdetail.json", JSON.stringify(deployedContracts));
  } catch (err) {
    console.log("error", err);
  }
});

subtask("deployticks", "ticks").setAction(async (taskArgs, hre) => {
  deployedContracts = require(fileName);
  const chainId = await hre.getChainId();
  console.log("---------------------Deploying ticks------------------------");
  const ticksContract = await hre.ethers.getContractFactory("Ticks");
  const ticks = await ticksContract.deploy();
  await ticks.deployed();
  console.log("Ticks deployed at", ticks.address);
  if (deployedContracts[chainId]) {
    deployedContracts[chainId].ticks = ticks.address;
  } else {
    deployedContracts[chainId] = { ticks: ticks.address };
  }
  try {
    fs.writeFileSync("contractdetail.json", JSON.stringify(deployedContracts));
  } catch (err) {
    console.log("error", err);
  }
});

subtask("deployswapexcecuter", "swapexcecuter").setAction(async (taskArgs, hre) => {
  deployedContracts = require(fileName);
  const chainId = await hre.getChainId();
  console.log("---------------------Deploying Swap Executer-------------------------");
  const swapExcecuterContract = await hre.ethers.getContractFactory("SwapExcecuter");
  const swapExcecuter = await swapExcecuterContract.deploy();
  await swapExcecuter.deployed();
  console.log("Swap Excecuter deployed at", swapExcecuter.address);
  if (deployedContracts[chainId]) {
    deployedContracts[chainId].swapExcecuter = swapExcecuter.address;
  } else {
    deployedContracts[chainId] = { swapExcecuter: swapExcecuter.address };
  }
  try {
    fs.writeFileSync("contractdetail.json", JSON.stringify(deployedContracts));
  } catch (err) {
    console.log("error", err);
  }
});

subtask("deployfeehandler", "feehandler").setAction(async (taskArgs, hre) => {
  deployedContracts = require(fileName);
  const chainId = await hre.getChainId();
  console.log("---------------------Deploying FeeHandler-------------------------");
  const feeHandlerContract = await hre.ethers.getContractFactory("FeeHandler");
  const feeHandler = await feeHandlerContract.deploy();
  await feeHandler.deployed();
  console.log("FeeHandler deployed at", feeHandler.address);
  if (deployedContracts[chainId]) {
    deployedContracts[chainId].feeHandler = feeHandler.address;
  } else {
    deployedContracts[chainId] = { feeHandler: feeHandler.address };
  }
  try {
    fs.writeFileSync("contractdetail.json", JSON.stringify(deployedContracts));
  } catch (err) {
    console.log("error", err);
  }
});

subtask("deployvalidators", "validators").setAction(async (taskArgs, hre) => {
  deployedContracts = require(fileName);
  const chainId = await hre.getChainId();
  console.log("---------------------Deploying Validators-------------------------");
  const validatorsContract = await hre.ethers.getContractFactory("Validators");
  const validators = await validatorsContract.deploy();
  await validators.deployed();
  console.log("Validators deployed at", validators.address);
  if (deployedContracts[chainId]) {
    deployedContracts[chainId].validators = validators.address;
  } else {
    deployedContracts[chainId] = { validators: validators.address };
  }
  try {
    fs.writeFileSync("contractdetail.json", JSON.stringify(deployedContracts));
  } catch (err) {
    console.log("error", err);
  }
});

subtask("deploypooldeployer", "pool deployer").setAction(async (taskArgs, hre) => {
  deployedContracts = require(fileName);
  const chainId = await hre.getChainId();
  console.log("---------------------Deploying Concentrated Pool Deployer-------");
  const ConcentratedPoolDeployerContract = await hre.ethers.getContractFactory("ConcentratedPoolDeployer", {
    libraries: {
      SwapExcecuter: deployedContracts[chainId].swapExcecuter,
      Validators: deployedContracts[chainId].validators,
      DyDxMath: deployedContracts[chainId].dydx,
      Ticks: deployedContracts[chainId].ticks,
      TickMath: deployedContracts[chainId].tickMath,
      FeeHandler: deployedContracts[chainId].feeHandler,
    },
  });
  const poolDeployer = await ConcentratedPoolDeployerContract.deploy();
  await poolDeployer.deployed();
  console.log("Pool Deployer deployed at", poolDeployer.address);
  console.log("InitcodeHash:", await poolDeployer.poolInitCode());
  if (deployedContracts[chainId]) {
    deployedContracts[chainId].poolDeployer = poolDeployer.address;
    deployedContracts[chainId].initcodeHash = await poolDeployer.poolInitCode();
  } else {
    deployedContracts[chainId] = { poolDeployer: poolDeployer.address };
  }
  try {
    fs.writeFileSync("contractdetail.json", JSON.stringify(deployedContracts));
  } catch (err) {
    console.log("error", err);
  }
});

subtask("deploypoolmanager", "pool manager").setAction(async (taskArgs, hre) => {
  deployedContracts = require(fileName);
  const chainId = await hre.getChainId();
  console.log("----------------------Deploying concentrated Pool Manager---------");
  const managerContract = await hre.ethers.getContractFactory("ConcentratedLiquidityPoolManager");
  const masterDeployer = deployedContracts[chainId].masterDeployer;
  const manager = await managerContract.deploy(masterDeployer, weth);
  await manager.deployed();
  console.log("manager deployed at", manager.address);
  if (deployedContracts[chainId]) {
    deployedContracts[chainId].poolManager = manager.address;
  } else {
    deployedContracts[chainId] = { poolManager: manager.address };
  }
  try {
    fs.writeFileSync("contractdetail.json", JSON.stringify(deployedContracts));
  } catch (err) {
    console.log("error", err);
  }
});

subtask("limitordermanager", "limitorder manager").setAction(async (taskArgs, hre) => {
  deployedContracts = require(fileName);
  const chainId = await hre.getChainId();
  console.log("----------------------Deploying limitorder Manager---------");
  const limitOrderManagerContract = await hre.ethers.getContractFactory("LimitOrderManager");
  const masterDeployer = deployedContracts[chainId].masterDeployer;
  const limitOrderManager = await limitOrderManagerContract.deploy(masterDeployer, weth);
  await limitOrderManager.deployed();
  console.log("limitorder manager deployed at", limitOrderManager.address);
  if (deployedContracts[chainId]) {
    deployedContracts[chainId].limitOrderManager = limitOrderManager.address;
  } else {
    deployedContracts[chainId] = { limitOrderManager: limitOrderManager.address };
  }
  try {
    fs.writeFileSync("contractdetail.json", JSON.stringify(deployedContracts));
  } catch (err) {
    console.log("error", err);
  }
});

subtask("deployfactory", "pool factory").setAction(async (taskArgs, hre) => {
  deployedContracts = require(fileName);
  const chainId = await hre.getChainId();
  console.log("---------------------Deploying concentrated Pool Factory-------");
  const factoryContract = await hre.ethers.getContractFactory("ConcentratedLiquidityPoolFactory");
  const masterDeployer = deployedContracts[chainId].masterDeployer;
  const limitOrderManager = deployedContracts[chainId].limitOrderManager;
  const poolDeployer = deployedContracts[chainId].poolDeployer;
  const factory = await factoryContract.deploy(masterDeployer, limitOrderManager, poolDeployer);
  await factory.deployed();
  console.log("factory deployed at", factory.address);
  if (deployedContracts[chainId]) {
    deployedContracts[chainId].factory = factory.address;
  } else {
    deployedContracts[chainId] = { factory: factory.address };
  }
  try {
    fs.writeFileSync("contractdetail.json", JSON.stringify(deployedContracts));
  } catch (err) {
    console.log("error", err);
  }
});

subtask("deployrouter", "router").setAction(async (taskArgs, hre) => {
  deployedContracts = require(fileName);
  const chainId = await hre.getChainId();
  const masterDeployer = deployedContracts[chainId].masterDeployer;
  const vault = deployedContracts[chainId].vault;
  console.log("----------------------Deploying Router-------------------------------");
  const routerContract = await hre.ethers.getContractFactory("DfynRouter");
  const router = await routerContract.deploy(vault, masterDeployer, weth);
  await router.deployed();
  console.log("router deployed at ", router.address);
  if (deployedContracts[chainId]) {
    deployedContracts[chainId].router = router.address;
  } else {
    deployedContracts[chainId] = { router: router.address };
  }
  try {
    fs.writeFileSync("contractdetail.json", JSON.stringify(deployedContracts));
  } catch (err) {
    console.log("error", err);
  }
});

subtask("deploytickmath", "tickmath").setAction(async (taskArgs, hre) => {
  deployedContracts = require(fileName);
  const chainId = await hre.getChainId();
  console.log("----------------------Deploying TickMath-------------------------------");
  const tickMathContract = await hre.ethers.getContractFactory("TickMath");
  const tickMath = await tickMathContract.deploy();
  await tickMath.deployed();
  console.log("tickMath deployed at ", tickMath.address);
  if (deployedContracts[chainId]) {
    deployedContracts[chainId].tickMath = tickMath.address;
  } else {
    deployedContracts[chainId] = { tickMath: tickMath.address };
  }
  try {
    fs.writeFileSync("contractdetail.json", JSON.stringify(deployedContracts));
  } catch (err) {
    console.log("error", err);
  }
});

subtask("deployconcentratedpoolhelper", "poolhelper").setAction(async (taskArgs, hre) => {
  deployedContracts = require(fileName);
  const chainId = await hre.getChainId();
  console.log("----------------------Deploying Concentrated Pool Helper-------------------------------");
  const ConcentratedLiquidityPoolHelperContract = await hre.ethers.getContractFactory(
    "ConcentratedLiquidityPoolHelper"
  );
  const concentratedLiquidityPoolHelper = await ConcentratedLiquidityPoolHelperContract.deploy();
  await concentratedLiquidityPoolHelper.deployed();
  console.log("concentratedLiquidityPoolHelper deployed at ", concentratedLiquidityPoolHelper.address);
  if (deployedContracts[chainId]) {
    deployedContracts[chainId].concentratedPoolhelper = concentratedLiquidityPoolHelper.address;
  } else {
    deployedContracts[chainId] = { concentratedPoolhelper: concentratedLiquidityPoolHelper.address };
  }
  try {
    fs.writeFileSync("contractdetail.json", JSON.stringify(deployedContracts));
  } catch (err) {
    console.log("error", err);
  }
});

subtask("deploydydxmath", "dydxmath").setAction(async (taskArgs, hre) => {
  deployedContracts = require(fileName);
  const chainId = await hre.getChainId();
  console.log("-----------------------Deploying DyDxMathMock ---------------------------------");
  const DyDxMathMockContract = await hre.ethers.getContractFactory("DyDxMathMock");
  const dydxMath = await DyDxMathMockContract.deploy();
  await dydxMath.deployed();
  console.log(" DyDxMathMock deployed at ", dydxMath.address);
  if (deployedContracts[chainId]) {
    deployedContracts[chainId].dydxMath = dydxMath.address;
  } else {
    deployedContracts[chainId] = { dydxMath: dydxMath.address };
  }
  try {
    fs.writeFileSync("contractdetail.json", JSON.stringify(deployedContracts));
  } catch (err) {
    console.log("error", err);
  }
});

subtask("deploydfynmath", "dfynmath").setAction(async (taskArgs, hre) => {
  deployedContracts = require(fileName);
  const chainId = await hre.getChainId();
  console.log("-----------------------Deploying DfynMathMock ---------------------------------");
  const DfynMathMockContract = await hre.ethers.getContractFactory("DfynMathMock");
  const dfynMathMock = await DfynMathMockContract.deploy();
  await dfynMathMock.deployed();
  console.log(" DfynMathMock deployed at ", dfynMathMock.address);
  if (deployedContracts[chainId]) {
    deployedContracts[chainId].dfynMath = dfynMathMock.address;
  } else {
    deployedContracts[chainId] = { dfynMath: dfynMathMock.address };
  }
  try {
    fs.writeFileSync("contractdetail.json", JSON.stringify(deployedContracts));
  } catch (err) {
    console.log("error", err);
  }
});

subtask("masterdeployerwhitelisting", "masterdeployer whitelisting")
  .addParam("contractaddress", "contract address")
  .setAction(async (taskArgs, hre) => {
    const chainId = await hre.getChainId();

    const masterDeployerContract = await hre.ethers.getContractFactory("MasterDeployer");
    const masterDeployer = deployedContracts[chainId].masterDeployer;
    const contractAddress = taskArgs.contractaddress;
    console.log("----------------------Whitelisting factory--------------------------");
    const masterDeployerInst = await masterDeployerContract.attach(masterDeployer);
    await masterDeployerInst.addToWhitelist(contractAddress);
  });

subtask("vaultwhitelisting", "vault whitelisting")
  .addParam("contractaddress", "contract address")
  .setAction(async (taskArgs, hre) => {
    const chainId = await hre.getChainId();

    const vaultContract = await hre.ethers.getContractFactory("Vault");
    const vaultAddress = deployedContracts[chainId].vault;
    const contractAddress = taskArgs.contractaddress;
    console.log("----------------------Whitelisting Contract--------------------------");
    const vault = await vaultContract.attach(vaultAddress);
    await vault.whitelistMasterContract(contractAddress, true);
  });

// subtask("setrebate", "set limitorder rebate")
// .addParam("rate", "rebate rate")
// .setAction(async (taskArgs, hre) => {
//   const chainId = await hre.getChainId();

//   const limitOrderManagerContract = await hre.ethers.getContractFactory("LimitOrderManager");
//   const limitOrderManagerAddress = deployedContracts[chainId].limitOrderManager;
//   const rate = taskArgs.rate;
//   console.log("----------------------Setting Rebate Rate--------------------------");
//   const limitOrderManager = await limitOrderManagerContract.attach(limitOrderManagerAddress);
//   await limitOrderManager.setLimitOrderCharge(rate,);
// });

task("whitelistcontract", "vault whitelisting")
  .addParam("contractaddress", "contract address")
  .setAction(async (taskArgs, hre) => {
    const chainId = await hre.getChainId();

    const vaultContract = await hre.ethers.getContractFactory("Vault");
    const vaultAddress = deployedContracts[chainId].vault;
    const contractAddress = taskArgs.contractaddress;
    console.log("----------------------Whitelisting Contract--------------------------");
    const vault = await vaultContract.attach(vaultAddress);
    await vault.whitelistMasterContract(contractAddress, true);
  });

task("getfees", "get fees")
  .addParam("pooladdress", "pool address")
  .setAction(async (taskArgs, hre) => {
    const chainId = await hre.getChainId();

    const poolContract = await hre.ethers.getContractFactory("ConcentratedLiquidityPool");
    const poolAddress = taskArgs.pooladdress;
    console.log("----------------------Fetching Protocol Fee --------------------------");
    const pool = await poolContract.attach(poolAddress);
    const protocolfee = await pool.getTokenProtocolFees();
    console.log("protocolfee", protocolfee);
  });

task("deploytoken").setAction(async function (taskArguments: TaskArguments, hre) {
  console.log("----------------------Deploying Weth:----------------------");
  const tokenContract = await hre.ethers.getContractFactory("ERC20Mock");
  const tokenName = "JOJO";
  const tokenSymbol = "JJ";
  const totalSupply = getBigNumber("1000000000");
  const token = await tokenContract.deploy(tokenName, tokenSymbol, totalSupply);
  await token.deployed();
  console.log("Deployed at", token.address);
});

task("deployhelper").setAction(async function (taskArguments: TaskArguments, hre) {
  const chainId = await hre.getChainId();
  console.log("----------------------Deploying helper:----------------------");
  const poolHelperContract = await hre.ethers.getContractFactory("PoolHelper");
  const poolhelper = await poolHelperContract.deploy();
  await poolhelper.deployed();
  console.log("Deployed at", poolhelper.address);
  if (deployedContracts[chainId]) {
    deployedContracts[chainId].poolHelper = poolhelper.address;
  } else {
    deployedContracts[chainId] = { poolHelper: poolhelper.address };
  }
  try {
    fs.writeFileSync("contractdetail.json", JSON.stringify(deployedContracts));
  } catch (err) {
    console.log("error", err);
  }
});

task("deploytickmathmock").setAction(async function (taskArguments: TaskArguments, hre) {
  const chainId = await hre.getChainId();
  console.log("----------------------Deploying tickmathMock:----------------------");
  const tickMathMockContract = await hre.ethers.getContractFactory("TickMathMock");
  const tickMathMock = await tickMathMockContract.deploy();
  await tickMathMock.deployed();
  console.log("Deployed at", tickMathMock.address);
  if (deployedContracts[chainId]) {
    deployedContracts[chainId].tickMathMock = tickMathMock.address;
  } else {
    deployedContracts[chainId] = { tickMathMock: tickMathMock.address };
  }
  try {
    fs.writeFileSync("contractdetail.json", JSON.stringify(deployedContracts));
  } catch (err) {
    console.log("error", err);
  }
});

task("deployquoter").setAction(async function (taskArguments: TaskArguments, hre) {
  const chainId = await hre.getChainId();

  console.log("----------------------Deploying quoter:----------------------");
  const quoterContract = await hre.ethers.getContractFactory("QuoterV2", {
    libraries: {
      PoolHelper: deployedContracts[chainId].poolHelper,
    },
  });
  const factory = deployedContracts[chainId].poolDeployer;
  const vault = deployedContracts[chainId].vault;
  const quoter = await quoterContract.deploy(factory, weth, vault);
  await quoter.deployed();
  console.log("Deployed at", quoter.address);

  if (deployedContracts[chainId]) {
    deployedContracts[chainId].quoter = quoter.address;
  } else {
    deployedContracts[chainId] = { quoter: quoter.address };
  }
  try {
    fs.writeFileSync("contractdetail.json", JSON.stringify(deployedContracts));
  } catch (err) {
    console.log("error", err);
  }
});

task("deploymixedquoter").setAction(async function (taskArguments: TaskArguments, hre) {
  const chainId = await hre.getChainId();

  console.log("----------------------Deploying quoter:----------------------");
  const mixedQuoterContract = await hre.ethers.getContractFactory("MixedRouteQuoterV1", {
    libraries: {
      PoolHelper: deployedContracts[chainId].poolHelper,
    },
  });
  const factory = deployedContracts[chainId].poolDeployer;
  const mixedQuoter = await mixedQuoterContract.deploy(
    factory,
    "0xE7Fb3e833eFE5F9c441105EB65Ef8b261266423B",
    "0x1F98431c8aD98523631AE4a59f267346ea31F984",
    weth
  );
  await mixedQuoter.deployed();
  console.log("Deployed at", mixedQuoter.address);

  if (deployedContracts[chainId]) {
    deployedContracts[chainId].mixedQuoter = mixedQuoter.address;
  } else {
    deployedContracts[chainId] = { mixedQuoter: mixedQuoter.address };
  }
  try {
    fs.writeFileSync("contractdetail.json", JSON.stringify(deployedContracts));
  } catch (err) {
    console.log("error", err);
  }
});

task("getquote")
  .addParam("tokenin")
  .addParam("tokenout")
  .addParam("amountin")
  .addParam("zeroforone")
  .setAction(async function (taskArguments: TaskArguments, hre) {
    const chainId = await hre.getChainId();

    const contractDetail = contractDetails[chainId];

    console.log("----------------------Deploying quoter:----------------------");
    const quoterContract = await hre.ethers.getContractFactory("QuoterV2", {
      libraries: {
        PoolHelper: "0x473Cc467C8b5F985f6503A9a1892170889896A75",
      },
    });
    const quoteraddress = "0x2c550A08f94dEff94dDcAa982724b37629efDfCb";
    const quoter = await quoterContract.attach(quoteraddress);

    const tokenIn = taskArguments.tokenin;
    const tokenOut = taskArguments.tokenout;
    const amountIn = getBigNumber(taskArguments.amountin);
    const zeroForOne = taskArguments.zeroforone;
    const recipient = "0x104AD5dfe08c75766B655343c048Ac38D2EC42f6";
    const unwrapVault = false;
    // const quoteInData = await hre.ethers.utils.defaultAbiCoder.encode(
    //   ["bool", "address", "bool", "uint256"],
    //   [zeroForOne,recipient, unwrapVault, amountIn]
    // );

    //   struct Data {
    //     bool zeroForOne;
    //     address recipient;
    //     bool unwrapVault;
    //     uint256 amountIn;
    // }

    const quoteInData = {
      zeroForOne: zeroForOne,
      recipient: "0x51a44188706ED756e2d6B6B63b9E27e27201B92A",
      unwrapVault: unwrapVault,
      amountIn: amountIn,
      pool: "0x39e41bD84D75F53e0D93A23F8946baE27e0ad24D",
    };

    // ["true","0x51a44188706ED756e2d6B6B63b9E27e27201B92A","false","10000000000000000000","0x39e41bD84D75F53e0D93A23F8946baE27e0ad24D"]
    const quotedata = await quoter.quoteExactInputSingle(tokenOut, tokenIn, quoteInData);
    console.log("Quote data", quotedata);
  });

task("deployfarm1").setAction(async function (taskArguments: TaskArguments, hre) {
  console.log("----------------------Deploying Farm:----------------------");
  const farmContract = await hre.ethers.getContractFactory("Farm");
  const vaultContract = await hre.ethers.getContractFactory("Vault");
  const vaultAddress = "0x7468c39d53270dC8410D4bbc0932CFA0526Af025";
  const vault = await vaultContract.attach(vaultAddress);
  const share = await vault.toShare("0x68446efb7e2e94786Db57411d984bDb680f7FE0d", "1000000000000000000000000", false);
  console.log(share.toString());
  const incentiveData = {
    owner: "0x311c9013d8A18FbA2426f0E620543409a2F31111",
    token: "0x68446efb7e2e94786Db57411d984bDb680f7FE0d",
    startTime: "1682595471",
    endTime: "1685161817",
    expiry: "1698381017",
    secondsClaimed: "0",
    rewardsUnclaimed: "1000000000000000000000000",
  };
  const poolAddress = "0x7f7fe0d52d7a85b618102575e3a2557d803e1923";
  const farmAddress = "0x889819B1116Ca1eA788d2E6Cca937aA24dc3B3b7";
  const farm = await farmContract.attach(farmAddress);
  await farm.addIncentive(poolAddress, incentiveData);
});
