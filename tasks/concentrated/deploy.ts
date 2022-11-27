import { task } from "hardhat/config";
import { keccak256 } from "@ethersproject/solidity";
import { TaskArguments } from "hardhat/types";
import { BigNumber } from "@ethersproject/bignumber";
import { pack } from "@ethersproject/solidity";
import { getSqrtX96FromPrice, nearestValidTick, getBigNumber } from "../utils/math";
import { ethers, network } from "hardhat";
import fs = require("fs");

let contractDetails = {};

task("deploycontracts").setAction(async function (taskArguments: TaskArguments, hre) {
  const chainId = await hre.getChainId();
  // console.log("----------------------Deploying Weth:----------------------");
  // const wethContract = await hre.ethers.getContractFactory("WETH9");
  // const weth = await wethContract.deploy();
  // await weth.deployed();
  // console.log("Deployed at", weth.address);

  // console.log("----------------------Deploying vault----------------------");
  const vaultContract = await hre.ethers.getContractFactory("Vault");
  // const vault = await vaultContract.deploy(weth.address);
  // await vault.deployed();
  // console.log("vault deployed at", vault.address);

  // console.log("----------------------Deploying MasterDeployer--------------");
  const masterDeployerContract = await hre.ethers.getContractFactory("MasterDeployer");
  // const barFee = 50;
  // const limitOrderFee = 2;
  // const vaultAdress = vault.address;
  // const barFeeTo = "0x02475766C533ADfb391c06a469Ea4190F4f9b00b";
  // const masterDeployer = await masterDeployerContract.deploy(barFee, barFeeTo, vaultAdress, limitOrderFee);
  // await masterDeployer.deployed();
  // console.log("MasterDeployer deployed at", masterDeployer.address);

  // console.log("---------------------Deploying dydx-------------------------");
  // const dydxContract = await hre.ethers.getContractFactory("DyDxMath");
  // const dydx = await dydxContract.deploy();
  // await dydx.deployed();
  // console.log("Dydx deployed at", dydx.address);

  // console.log("---------------------Deploying ticks------------------------");
  // const ticksContract = await hre.ethers.getContractFactory("Ticks");
  // const ticks = await ticksContract.deploy();
  // await ticks.deployed();
  // console.log("Ticks deployed at", ticks.address);

  // console.log("---------------------Deploying Swap Executer-------------------------");
  // const swapExcecuterContract = await hre.ethers.getContractFactory("SwapExcecuter", {
  //   libraries: {
  //     Ticks: ticks.address,
  //   },
  // });
  // const swapExcecuter = await swapExcecuterContract.deploy();
  // await swapExcecuter.deployed();
  // console.log("Swap Excecuter deployed at", swapExcecuter.address);

  // console.log("---------------------Deploying Validators-------------------------");
  // const validatorsContract = await hre.ethers.getContractFactory("Validators");
  // const validators = await validatorsContract.deploy();
  // await validators.deployed();
  // console.log("Validators deployed at", validators.address);

  // console.log("---------------------Deploying Concentrated Pool Deployer-------");
  // const ConcentratedPoolDeployerContract = await hre.ethers.getContractFactory("ConcentratedPoolDeployer", {
  //   libraries: {
  //     SwapExcecuter: swapExcecuter.address,
  //     Validators: validators.address,
  //     DyDxMath: dydx.address,
  //     Ticks: ticks.address,
  //   },
  // });
  // const poolDeployer = await ConcentratedPoolDeployerContract.deploy();
  // await poolDeployer.deployed();
  // console.log("Pool Deployer deployed at", poolDeployer.address);
  // console.log("InitcodeHash:", await poolDeployer.poolInitCode());

  // console.log("----------------------Deploying concentrated Pool Manager---------");
  // const managerContract = await hre.ethers.getContractFactory("ConcentratedLiquidityPoolManager");
  // const manager = await managerContract.deploy(masterdeployer, weth);
  // await manager.deployed();
  // console.log("manager deployed at", manager.address);

  // console.log("----------------------Deploying limitorder Manager---------");
  // const limitOrderManagerContract = await hre.ethers.getContractFactory("LimitOrderManager");
  // const limitOrderManager = await limitOrderManagerContract.deploy(masterdeployer, weth);
  // await limitOrderManager.deployed();
  // console.log("limitorder manager deployed at", limitOrderManager.address);

  // console.log("---------------------Deploying concentrated Pool Factory-------");
  // const factoryContract = await hre.ethers.getContractFactory("ConcentratedLiquidityPoolFactory");
  // const factory = await factoryContract.deploy(masterdeployer, limitOrderManager.address,poolDeployerAddress);
  // await factory.deployed();
  // console.log("factory deployed at", factory.address);

  // console.log("----------------------Whitelisting factory--------------------------");
  // const masterDeployerInst = await masterDeployerContract.attach(masterdeployer);
  // await masterDeployerInst.addToWhitelist(factory.address);

  // console.log("----------------------Deploying Router-------------------------------");
  // const routerContract = await hre.ethers.getContractFactory("DfynRouter");
  // const router = await routerContract.deploy(vaultAddress, masterdeployer, weth);
  // await router.deployed();
  // console.log("router deployed at ", router.address);

  // console.log("----------------------Deploying TickMath-------------------------------");
  // const tickMathContract = await hre.ethers.getContractFactory("TickMathMock");
  // const tickMath = await tickMathContract.deploy();
  // await tickMath.deployed();
  // console.log("tickMath deployed at ", tickMath.address);

  // console.log("----------------------Whitelisting Manager Contract On Vault-------------------------------");
  // await vault.whitelistMasterContract(manager.address, true);

  // console.log("----------------------Whitelisting LimitOrder Manager Contract On Vault-------------------------------");
  // await vault.whitelistMasterContract(limitOrderManager.address, true);

  // console.log("----------------------Whitelisting Router Contract On Vault-------------------------------");
  // await vault.whitelistMasterContract(router.address, true);

  // console.log("----------------------Deploying Concentrated Pool Helper-------------------------------");
  // const ConcentratedLiquidityPoolHelperContract = await hre.ethers.getContractFactory(
  //   "ConcentratedLiquidityPoolHelper"
  // );
  // const concentratedLiquidityPoolHelper = await ConcentratedLiquidityPoolHelperContract.deploy();
  // await concentratedLiquidityPoolHelper.deployed();
  // console.log("concentratedLiquidityPoolHelper deployed at ", concentratedLiquidityPoolHelper.address);

  // console.log("-----------------------Deploying DyDxMathMock ---------------------------------");
  // const DyDxMathMockContract = await hre.ethers.getContractFactory("DyDxMathMock");
  // const dydxMath = await DyDxMathMockContract.deploy();
  // await dydxMath.deployed();
  // console.log(" DyDxMathMock deployed at ", dydxMath.address);

  // console.log("-----------------------Deploying DfynMathMock ---------------------------------");
  // const DfynMathMockContract = await hre.ethers.getContractFactory("DfynMathMock");
  // const dfynMathMock = await DfynMathMockContract.deploy();
  // await dfynMathMock.deployed();
  // console.log(" DfynMathMock deployed at ", dfynMathMock.address);

  contractDetails[chainId] = {
    weth: "0x167628306A8D5C1748cf0E87E5307068f18f119E",
    vault: "0x7a686987E923223b29ce6a92673d5eccB72D1C05",
    masterDeployer: "0x849A0006723492f2445A533a1DdfF863bbD33b57",
    dydx: "0x8424b323abdD19385A2ff44Bdd127374D9C95EE0",
    ticks: "0x40B340aa4aA4dDE7652f69BE679A7d81EE320B3B",
    swapExcecuter: "0x32CAd1A1429a54C5Ab6d1941158E06720eb0589E",
    validators: "0x30543ccf0F853437d989CdB079Ee0b8Fc66bDbf3",
    poolDeployer: "0x4d6558164E91Cb2dFdAaE0b145FD567A36bf28c4",
    concentratedpoolmanager: "0x7b2658402a4C9A5e25268c9862a60FdD0B36323C",
    limitOrderManager: "0x334cc74deb5c77Bb09Ab75DF7CD19e7EDcC6B40F",
    factory: "0xbD92a50AF4F86A3B1B3fa5265667EE54e8e5E25E",
    router: "0xc508D6c478399D4388637e0b08ddc14d700008C7",
    tickMath: "0x901FAE670d38729D6a12b93f0E6671cA46D40edf",
    concentratedLiquidityPoolHelper: "0xb7aaC951c9c7B2ec05cf5e761cc70D4D88bCF9fb",
    dydxMath: "0x70566849098124FdE546B147Ae1259Cf1895F454",
    dfynMathMock: "0xae70357e9Cc0DdfEF065C18CCB7437f71786234A",
    poolHelper: "0x6E5354527a4a367670FdA22403aBA443deA90248",
    quoter: "0x765b39B9AE50A50417bDa20e1dC52143d4B030D4",
    poolInit: "0x37b92ae39dbd52ce13f7d0e7fbf0cf32db780c5f3ee251726fab96e1c8ff34aa",
  };
  console.log(contractDetails);
  try {
    fs.writeFileSync("contractdetail.json", JSON.stringify(contractDetails));
  } catch (err) {
    console.log("error", err);
  }
});

task("deploytoken").setAction(async function (taskArguments: TaskArguments, hre) {
  console.log("----------------------Deploying Weth:----------------------");
  const tokenContract = await hre.ethers.getContractFactory("ERC20Mock");
  const tokenName = "LODU2";
  const tokenSymbol = "LD2";
  const totalSupply = getBigNumber("10000000");
  const token = await tokenContract.deploy(tokenName, tokenSymbol, totalSupply);
  await token.deployed();
  console.log("Deployed at", token.address);
});

task("deployhelper").setAction(async function (taskArguments: TaskArguments, hre) {
  console.log("----------------------Deploying helper:----------------------");
  const poolHelperContract = await hre.ethers.getContractFactory("PoolHelper");
  const poolhelper = await poolHelperContract.deploy();
  await poolhelper.deployed();
  console.log("Deployed at", poolhelper.address);
});

task("deployquoter").setAction(async function (taskArguments: TaskArguments, hre) {
  const chainId = await hre.getChainId();

  const contractDetail = contractDetails[chainId];

  console.log("----------------------Deploying quoter:----------------------");
  const quoterContract = await hre.ethers.getContractFactory("QuoterV2", {
    libraries: {
      PoolHelper: "0x6E5354527a4a367670FdA22403aBA443deA90248",
    },
  });

  const factory = "0x4d6558164E91Cb2dFdAaE0b145FD567A36bf28c4";
  const weth = "0x167628306A8D5C1748cf0E87E5307068f18f119E";
  const quoter = await quoterContract.deploy(factory, weth);
  await quoter.deployed();
  console.log("Deployed at", quoter.address);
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
        PoolHelper: "0x6E5354527a4a367670FdA22403aBA443deA90248",
      },
    });
    const quoteraddress = "0x765b39B9AE50A50417bDa20e1dC52143d4B030D4";
    const quoter = await quoterContract.attach(quoteraddress);

    const tokenIn = taskArguments.tokenin;
    const tokenOut = taskArguments.tokenout;
    const amountIn = getBigNumber(taskArguments.amountin);
    const zeroForOne = taskArguments.zeroforone;
    const recipient = "0x33bCDe3dA095C1D2681F3167E5696bf5b7d4F321";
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
    const path = pack(["address", "address"], [tokenIn, tokenOut]);

    const deployData = hre.ethers.utils.defaultAbiCoder.encode(
      ["bool", "address", "bool", "uint256"],
      [false, recipient, true, getBigNumber(1)]
    );

    // ["true","0x51a44188706ED756e2d6B6B63b9E27e27201B92A","false","10000000000000000000","0x39e41bD84D75F53e0D93A23F8946baE27e0ad24D"]
    const quotedata = await quoter.callStatic.quoteExactInput(path, deployData);
    console.log("Quote data", quotedata);
  });

task("getpoolinit").setAction(async function (taskArguments: TaskArguments, hre) {
  const chainId = await hre.getChainId();
  console.log("----------------------Deploying quoter:----------------------");
  const poolDeployerContract = await hre.ethers.getContractFactory("ConcentratedPoolDeployer", {
    libraries: {
      SwapExcecuter: "0x6941F5EC0266d7D75172069B5F24dC175a5AE6d7",
      Validators: "0x724EA5a6e6C4814a43b258E87B2Ca5F9D3d3AcC0",
      DyDxMath: "0x2240fd3B3D687E295caE579351545eED365071d2",
      Ticks: "0x801c98f4Ef88198ac6790182f6cbeA094c9E44D4",
    },
  });
  const pooldeployer = await poolDeployerContract.attach("0xCaEE45acDCcA13380e9895674e28668a7a97C353");
  const inicode = await pooldeployer.poolInitCode();
  console.log(inicode);
});

task("deployconcentratedhelper").setAction(async function (taskArguments: TaskArguments, hre) {
  console.log("----------------------Deploying helper:----------------------");
  const poolHelperContract = await hre.ethers.getContractFactory("ConcentratedLiquidityPoolHelper");
  const poolhelper = await poolHelperContract.deploy();
  await poolhelper.deployed();
  console.log("Deployed at", poolhelper.address);
});
