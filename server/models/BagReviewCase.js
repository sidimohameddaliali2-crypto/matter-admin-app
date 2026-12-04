import mongoose from 'mongoose';
const schema=new mongoose.Schema({
  subjectKey:{type:String,required:true,unique:true},bagId:String,
  kind:{type:String,enum:['movement_exception']},
  attempt:{
    eventId:String,operationId:String,action:String,actor:{type:mongoose.Schema.Types.ObjectId,ref:'User'},
    driver:{type:mongoose.Schema.Types.ObjectId,ref:'User'},delivery:{type:mongoose.Schema.Types.ObjectId,ref:'Delivery'},
    customerId:String,scanCode:String,acquisition:String,scannedAt:Date,occurredAt:Date,receivedAt:Date,
    occurredAtSource:{type:String,enum:['qr_scan','manual_entry','queue_submission','reported_time','server_received']},
    reason:String,photoUrl:String,
  },
  status:{type:String,enum:['open','in_review','awaiting_evidence','ready_for_correction'],default:'open'},
  assignedTo:{type:mongoose.Schema.Types.ObjectId,ref:'User',default:null},
  note:{type:String,maxlength:2000,default:''},version:{type:Number,default:1},
  history:[{status:String,note:String,actor:{type:mongoose.Schema.Types.ObjectId,ref:'User'},timestamp:{type:Date,default:Date.now}}]
},{timestamps:true});
export default mongoose.model('BagReviewCase',schema);
