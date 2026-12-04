import mongoose from 'mongoose';

const schema = new mongoose.Schema({
  retainedSelectionId: mongoose.Schema.Types.ObjectId,
  matterCustomerId: String,
  original: mongoose.Schema.Types.Mixed,
}, { strict: false, autoCreate: false, autoIndex: false });

export default mongoose.model('MenuSelectionArchive', schema, 'menuselectionrecordarchives');
