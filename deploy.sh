# npx hardhat clean
npx hardhat compile
npx hardhat deploycontracts --network ganache 
npx hardhat deploytoken --network ganache 
npx hardhat deploytoken --network ganache 
npx hardhat deployhelper --network ganache
npx hardhat deploypool --network ganache --token0 0xf56Ea7e215a6e82B20BDfCd929af17C3285F6543 --token1 0x2dcf73B7542fc3aCA20eacE912333C6169b18587
npx hardhat deployquoter --network ganache
npx hardhat checkpool --network ganache --token0 0xf56Ea7e215a6e82B20BDfCd929af17C3285F6543 --token1 0x2dcf73B7542fc3aCA20eacE912333C6169b18587
npx hardhat approvetoken --network ganache --token 0xf56Ea7e215a6e82B20BDfCd929af17C3285F6543  --tokenamount 1000000  --spender 0x82Ef89455f6464B9A914827771B722441DC7ae96
npx hardhat approvetoken --network ganache --token 0x2dcf73B7542fc3aCA20eacE912333C6169b18587  --tokenamount 1000000  --spender 0x82Ef89455f6464B9A914827771B722441DC7ae96
npx hardhat approvevault --network ganache --owner 0x51a44188706ED756e2d6B6B63b9E27e27201B92A --spender 0x77d12A1947eE11adE8bFe2D04D346cf2416e530b
npx hardhat addliquidity --network ganache --pool 0x9DD0a3D5fd2949fdF38c7136b75a9360535B8aDd  --upperprice 400 --lowerprice 1 --amount0 1000 --amount1 2000
# npx hardhat approvetoken --network ganache --token 0xf56Ea7e215a6e82B20BDfCd929af17C3285F6543  --tokenamount 1000  --spender 0x82Ef89455f6464B9A914827771B722441DC7ae96
# npx hardhat depositvault --network ganache --token 0xf56Ea7e215a6e82B20BDfCd929af17C3285F6543 --from 0x51a44188706ED756e2d6B6B63b9E27e27201B92A --to 0x51a44188706ED756e2d6B6B63b9E27e27201B92A  --amount 100
# npx hardhat approvetoken --network ganache --token 0x2dcf73B7542fc3aCA20eacE912333C6169b18587  --tokenamount 1000  --spender 0x82Ef89455f6464B9A914827771B722441DC7ae96
# npx hardhat depositvault --network ganache --token 0x2dcf73B7542fc3aCA20eacE912333C6169b18587 --from 0x51a44188706ED756e2d6B6B63b9E27e27201B92A --to 0x51a44188706ED756e2d6B6B63b9E27e27201B92A  --amount 100
# npx hardhat approvevault --network ganache --owner 0x51a44188706ED756e2d6B6B63b9E27e27201B92A --spender 0xfBdBC0ce9d8634f43478a16C98FC2a721A1F13FE
# ganache-cli --account 0x40d3ab62b97d8beff5d3f095afbde9630587b11c06ce89d88f29d35895aa7a7b,1000000000000000000000000000000
# ["true","0x5B38Da6a701c568545dCfcB03FcB875f56beddC4","false","10","0x38a5BE4776E69cdf07FAcc52D145302c62c9184F"]