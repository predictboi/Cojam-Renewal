// Test-only entry point. Never include a network URL, public account, fork or private key here.
require('@nomicfoundation/hardhat-toolbox');
module.exports = {
  solidity: {version: '0.8.28', settings: {optimizer:{enabled:true,runs:200},evmVersion:'paris'}},
  defaultNetwork: 'hardhat',
  networks: {hardhat:{chainId:31337, initialDate:'2026-12-14T00:00:00.000Z'}},
};
