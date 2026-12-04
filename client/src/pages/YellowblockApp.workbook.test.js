import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import * as XLSXReader from 'xlsx';
import XLSX from 'xlsx-js-style';
import { bulkUploadYellowblockAssets } from '../store/slices/yellowblockSlice';
import YellowblockApp from './YellowblockApp';

const mockState = {
  auth: { user: { email: 'fixture@example.invalid' } },
  yellowblock: {
    configured: true, selectedOrder: null, orderDetailLoading: false,
    orders: [], ordersPagination: {}, thirdPartyCompanies: [], thirdPartyAssignments: [],
    assets: [], assetUsageStats: {}, assetUsageLogsByAssetId: {},
  },
};
const mockDispatch = jest.fn(async action => ({ ...action, payload: { created: 1, errors: [] } }));
jest.mock('react-redux',()=>({useDispatch:()=>mockDispatch,useSelector:selector=>selector(mockState)}));
jest.mock('react-router-dom',()=>({useNavigate:()=>jest.fn()}));
jest.mock('./Events',()=>()=>null);
jest.mock('../store/slices/authSlice',()=>({logout:jest.fn()}));
jest.mock('../store/slices/yellowblockSlice',()=>Object.fromEntries([
  'fetchYellowblockConfigStatus','fetchYellowblockOrders','fetchYellowblockOrderDetail',
  'fetchYellowblockProducts','fetchYellowblockAssets','createYellowblockAsset','updateYellowblockAsset',
  'bulkUploadYellowblockAssets','fetchYellowblockAssetUsageLogs','fetchYellowblockAssetUsageStats',
  'fetchThirdPartyCompanies','fetchThirdPartyAssignments','createThirdPartyCompany',
  'assignOrdersToThirdParty','clearSelectedOrder','clearError',
].map(type=>[type,Object.assign(jest.fn(payload=>({type,payload})),{rejected:{match:()=>false}})])));
jest.mock('xlsx',()=>({read:jest.fn(),utils:{sheet_to_json:jest.fn()}}));
jest.mock('xlsx-js-style',()=>({
  read:jest.fn(()=>{throw new Error('The style writer must never parse uploaded files');}),
  utils:{book_new:jest.fn(()=>({})),aoa_to_sheet:jest.fn(()=>({})),book_append_sheet:jest.fn()},
  writeFile:jest.fn(),
}));
global.IS_REACT_ACT_ENVIRONMENT = true;

let node,root;
const click=async label=>act(async()=>[...node.querySelectorAll('button')].find(button=>button.textContent.trim()===label).click());
const upload=async()=>{
  const bytes=new Uint8Array([80,75,3,4]).buffer;
  const file=node.querySelector('input[accept=".xlsx,.xls,.csv"]');
  Object.defineProperty(file,'files',{value:[{arrayBuffer:async()=>bytes}]});
  await act(async()=>file.dispatchEvent(new Event('change',{bubbles:true})));
  return bytes;
};
beforeEach(async()=>{
  jest.clearAllMocks();
  mockDispatch.mockImplementation(async action=>({...action,payload:{created:1,errors:[]}}));
  XLSX.read.mockImplementation(()=>{throw new Error('The style writer must never parse uploaded files');});
  XLSX.utils.book_new.mockReturnValue({});
  XLSX.utils.aoa_to_sheet.mockReturnValue({});
  XLSXReader.read.mockReturnValue({SheetNames:['Assets'],Sheets:{Assets:{}}});
  XLSXReader.utils.sheet_to_json.mockReturnValue([
    ['ITEM TYPE','ITEM NAME','UNIT PRICE','TOTAL COUNT AVAILABLE','TOTAL COUNTED USED','BOX STORED'],
    ['Furniture','Fixture chair',45,100,12,'Box A3'],
  ]);
  node=document.createElement('div');document.body.appendChild(node);root=createRoot(node);
  await act(async()=>root.render(<YellowblockApp/>));await click('Asset Management');
});
afterEach(async()=>{await act(async()=>root.unmount());node.remove();});

test('asset imports use the patched reader while template exports retain the style writer',async()=>{
  const bytes=await upload();
  expect(XLSXReader.read).toHaveBeenCalledWith(bytes,{type:'array'});
  expect(XLSX.read).not.toHaveBeenCalled();
  expect(bulkUploadYellowblockAssets).toHaveBeenCalledWith([{
    imageUrl:'',itemType:'Furniture',itemName:'Fixture chair',dimension:'',material:'',
    unitPrice:45,totalCountAvailable:100,totalCountUsed:12,placeOfStorage:'Box A3',
  }]);
  expect(node.textContent).toContain('Imported 1 asset');
  await click('Template');
  expect(XLSX.writeFile).toHaveBeenCalledWith(expect.any(Object),'yellowblock_assets_template.xlsx');
  expect(XLSX.utils.aoa_to_sheet.mock.calls[0][0][0]).toContain('TOTAL COUNTED USED');
  expect(XLSXReader.read).toHaveBeenCalledTimes(1);
});

test('a rejected asset workbook shows the parse error without a fallback parser or upload',async()=>{
  XLSXReader.read.mockImplementationOnce(()=>{throw new Error('Fixture workbook is malformed');});
  await upload();
  expect(node.textContent).toContain('Fixture workbook is malformed');
  expect(XLSXReader.read).toHaveBeenCalledTimes(1);expect(XLSX.read).not.toHaveBeenCalled();
  expect(bulkUploadYellowblockAssets).not.toHaveBeenCalled();expect(XLSX.writeFile).not.toHaveBeenCalled();
});
