import mongoose from 'mongoose';
const schema=new mongoose.Schema({
  subjectKey:{type:String,required:true,unique:true},bagId:String,
  status:{type:String,enum:['open','in_review','awaiting_evidence','ready_for_correction'],default:'open'},
  attempt: {
    action:String, eventId:String, reason:String, actor:{type:mongoose.Schema.Types.ObjectId,ref:'User'},
    driverId:{type:mongoose.Schema.Types.ObjectId,ref:'User'}, deliveryId:{type:mongoose.Schema.Types.ObjectId,ref:'Delivery'},
    customerId:String, acquisition:{type:String,enum:['qr','manual','unknown']}, scannedAt:Date, occurredAt:Date,
    priorCustody: {recordId:String,state:String,location:String,driverId:String,pendingDriverId:String,
      customerId:String,deliveryId:String,version:Number}
  },
  assignedTo:{type:mongoose.Schema.Types.ObjectId,ref:'User',default:null},
  note:{type:String,maxlength:2000,default:''},version:{type:Number,default:1},
  history:[{status:String,note:String,actor:{type:mongoose.Schema.Types.ObjectId,ref:'User'},timestamp:{type:Date,default:Date.now}}]
},{timestamps:true});
export default mongoose.model('BagReviewCase',schema);
