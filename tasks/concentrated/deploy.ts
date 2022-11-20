import { task } from "hardhat/config";
import { keccak256 } from "@ethersproject/solidity";
import { TaskArguments } from "hardhat/types";
import { BigNumber } from "@ethersproject/bignumber";
import { getSqrtX96FromPrice, nearestValidTick, getBigNumber } from "../utils/math";
import { ethers, network } from "hardhat";
import fs = require("fs");

let contractDetails = {};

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
      PoolHelper: "0x1885d2BBf2221BAF71C8EA49eF5c2cba51bf0A39",
    },
  });

  const factory = "0xCaEE45acDCcA13380e9895674e28668a7a97C353";
  const weth = "0x4283058a52aE3391eD348AB21E0f8e10e2fcb475";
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
