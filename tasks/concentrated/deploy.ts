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

  const wethAddress = "0x0d500b1d8e8ef31e21c99d1db9a6444d3adf1270";
  const vaultAddress = "0x2Eb670EF318C7D0C62157f7Be88B53F450112ED1";
  const masterDeployerAddress = "0x84D326F72173692477968d6cFE2b5A2396a5cc0F";
  const dydxaddress = "0x14EABC74B45D56792Cb03a8da3FdE9A0260487cD";
  const tickAddress = "0x19307cdcCb285e9BBba66ef5361C5Fc4472e6Be9";
  const swapExcecuterAddress = "0xB9F62CfA86Bca8833699721093159d79Bfa785b4";
  const validatorsAddress = "0x9DeC3AcB14BbC7575C6Bc56E31D246d5B9a0B3eD";
  const poolDeployerAddress = "0x05A9441b71Be07DF7C72b4a1FC1EC873a17EBC95";
  const poolInitCodeHash = "0xdc1a4ce71a041183d797dddcce8fa6fe81dc597a561ecd4613d0c9979b38a12c";
  const concentratedPoolManagerAddress = "0x1d63DfF8fb220EF79eDCBEd97561ae77b739B610";
  const limitorderManagerAddress = "0x1deee2C017FF092D85aca2D8c6e463458DC6c47d";
  const factoryAddress = "0x774c57196Ccb41e77357c2c21299FD84e43231bD";
  const routerAddress = "0xefb63d8C1FAE56cf155035D99BE9b2Ee4cBFA58b";
  const tickMathAddress = "0xA0e6953604B9d2cFd10DAD7ee385611f53cc4634";
  const concentratedPoolhelperAddress = "0xD643E3f16d84C4C6286B9f3B838130119D20e677";
  const dydxMathMockAddress = "0x509289B9e8f09ac6A13C234d415806FE49D59d80";
  const dfynMathMockAddress = "0xc0e83F05eb9946EDDaDC27C19C7D96F4102b7873";
  const poolHelperAddress = "0xDF69Db89FF92b591b666BafA1b28dfCf8BE23780";
  const quoterAddress = "0x0822965bd8D672A4daF3f2de3D65705DAb6cD4aC";

  // console.log("----------------------Deploying vault----------------------");
  const vaultContract = await hre.ethers.getContractFactory("Vault");
  // const vault = await vaultContract.deploy(wethAddress);
  // await vault.deployed();
  // console.log("vault deployed at", vault.address);

  // console.log("----------------------Deploying MasterDeployer--------------");
  // const masterDeployerContract = await hre.ethers.getContractFactory("MasterDeployer");
  // const barFee = 100;
  // const limitOrderFee = 100;
  // const vaultAdress = vaultAddress;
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
  //     Ticks: tickAddress,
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
  //     SwapExcecuter: swapExcecuterAddress,
  //     Validators: validatorsAddress,
  //     DyDxMath: dydxaddress,
  //     Ticks: tickAddress,
  //   },
  // });
  // const poolDeployer = await ConcentratedPoolDeployerContract.deploy();
  // await poolDeployer.deployed();
  // console.log("Pool Deployer deployed at", poolDeployer.address);
  // console.log("InitcodeHash:", await poolDeployer.poolInitCode());

  // console.log("----------------------Deploying concentrated Pool Manager---------");
  // const managerContract = await hre.ethers.getContractFactory("ConcentratedLiquidityPoolManager");
  // const manager = await managerContract.deploy(masterDeployerAddress, wethAddress);
  // await manager.deployed();
  // console.log("manager deployed at", manager.address);

  // console.log("----------------------Deploying limitorder Manager---------");
  // const limitOrderManagerContract = await hre.ethers.getContractFactory("LimitOrderManager");
  // const limitOrderManager = await limitOrderManagerContract.deploy(masterDeployerAddress, wethAddress);
  // await limitOrderManager.deployed();
  // console.log("limitorder manager deployed at", limitOrderManager.address);

  // console.log("---------------------Deploying concentrated Pool Factory-------");
  // const factoryContract = await hre.ethers.getContractFactory("ConcentratedLiquidityPoolFactory");
  // const factory = await factoryContract.deploy(masterDeployerAddress,limitorderManagerAddress,poolDeployerAddress);
  // await factory.deployed();
  // console.log("factory deployed at", factory.address);

  // console.log("----------------------Whitelisting factory--------------------------");
  // const masterDeployerInst = await masterDeployerContract.attach(masterDeployerAddress);
  // await masterDeployerInst.addToWhitelist(factoryAddress);

  // console.log("----------------------Deploying Router-------------------------------");
  // const routerContract = await hre.ethers.getContractFactory("DfynRouter");
  // const router = await routerContract.deploy(vaultAddress, masterDeployerAddress, wethAddress);
  // await router.deployed();
  // console.log("router deployed at ", router.address);

  // console.log("----------------------Deploying TickMath-------------------------------");
  // const tickMathContract = await hre.ethers.getContractFactory("TickMathMock");
  // const tickMath = await tickMathContract.deploy();
  // await tickMath.deployed();
  // console.log("tickMath deployed at ", tickMath.address);
  // const vault=await vaultContract.attach(vaultAddress)
  // console.log("----------------------Whitelisting Manager Contract On Vault-------------------------------");
  // await vault.whitelistMasterContract(concentratedPoolManagerAddress, true);

  // console.log("----------------------Whitelisting LimitOrder Manager Contract On Vault-------------------------------");
  // await vault.whitelistMasterContract(limitorderManagerAddress, true);

  // console.log("----------------------Whitelisting Router Contract On Vault-------------------------------");
  // await vault.whitelistMasterContract(routerAddress, true);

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
    weth: "0x0d500b1d8e8ef31e21c99d1db9a6444d3adf1270",
    vault: "0x2Eb670EF318C7D0C62157f7Be88B53F450112ED1",
    masterDeployer: "0x84D326F72173692477968d6cFE2b5A2396a5cc0F",
    dydx: "0x14EABC74B45D56792Cb03a8da3FdE9A0260487cD",
    ticks: "0x19307cdcCb285e9BBba66ef5361C5Fc4472e6Be9",
    swapExcecuter: "0xB9F62CfA86Bca8833699721093159d79Bfa785b4",
    validators: "0x9DeC3AcB14BbC7575C6Bc56E31D246d5B9a0B3eD",
    poolDeployer: "0x05A9441b71Be07DF7C72b4a1FC1EC873a17EBC95",
    concentratedpoolmanager: "0x1d63DfF8fb220EF79eDCBEd97561ae77b739B610",
    limitOrderManager: "0x1deee2C017FF092D85aca2D8c6e463458DC6c47d",
    factory: "0x774c57196Ccb41e77357c2c21299FD84e43231bD",
    router: "0xefb63d8C1FAE56cf155035D99BE9b2Ee4cBFA58b",
    tickMath: "0xA0e6953604B9d2cFd10DAD7ee385611f53cc4634",
    concentratedLiquidityPoolHelper: "0xD643E3f16d84C4C6286B9f3B838130119D20e677",
    dydxMath: "0x509289B9e8f09ac6A13C234d415806FE49D59d80",
    dfynMathMock: "0xc0e83F05eb9946EDDaDC27C19C7D96F4102b7873",
    poolHelper: "0xDF69Db89FF92b591b666BafA1b28dfCf8BE23780",
    quoter: "0x0822965bd8D672A4daF3f2de3D65705DAb6cD4aC",
    poolInit: "0xdc1a4ce71a041183d797dddcce8fa6fe81dc597a561ecd4613d0c9979b38a12c",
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
      PoolHelper: "0xDF69Db89FF92b591b666BafA1b28dfCf8BE23780",
    },
  });

  const factory = "0x05A9441b71Be07DF7C72b4a1FC1EC873a17EBC95";
  const weth = "0x0d500b1d8e8ef31e21c99d1db9a6444d3adf1270";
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

// wethAddress='0x0d500b1d8e8ef31e21c99d1db9a6444d3adf1270'
//   vaultAddress='0x2Eb670EF318C7D0C62157f7Be88B53F450112ED1'
//   masterDeployerAddress='0x84D326F72173692477968d6cFE2b5A2396a5cc0F'
//   dydxaddress='0x14EABC74B45D56792Cb03a8da3FdE9A0260487cD'
//   tickAddress='0x19307cdcCb285e9BBba66ef5361C5Fc4472e6Be9'
//   swapExcecuterAddress='0xB9F62CfA86Bca8833699721093159d79Bfa785b4'
//   validatorsAddress='0x9DeC3AcB14BbC7575C6Bc56E31D246d5B9a0B3eD'
//   poolDeployerAddress='0x05A9441b71Be07DF7C72b4a1FC1EC873a17EBC95'
//   poolInitCodeHash='0xdc1a4ce71a041183d797dddcce8fa6fe81dc597a561ecd4613d0c9979b38a12c'
//   concentratedPoolManagerAddress='0x1d63DfF8fb220EF79eDCBEd97561ae77b739B610'
//   limitorderManagerAddress='0x1deee2C017FF092D85aca2D8c6e463458DC6c47d'
//   factoryAddress = '0x774c57196Ccb41e77357c2c21299FD84e43231bD'
//   routerAddress='0xefb63d8C1FAE56cf155035D99BE9b2Ee4cBFA58b'
//   tickMathAddress='0xA0e6953604B9d2cFd10DAD7ee385611f53cc4634'
//   concentratedPoolhelperAddress='0xD643E3f16d84C4C6286B9f3B838130119D20e677'
//   dydxMathMockAddress='0x509289B9e8f09ac6A13C234d415806FE49D59d80'
//   dfynMathMockAddress='0xc0e83F05eb9946EDDaDC27C19C7D96F4102b7873'
//   poolHelperAddress='0xDF69Db89FF92b591b666BafA1b28dfCf8BE23780'
//   quoterAddress='0x0822965bd8D672A4daF3f2de3D65705DAb6cD4aC'
