const mongoose = require('mongoose');

const matchSchema = new mongoose.Schema(
  {
    viewerUserId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'UserProfile',
      required: true,
      index: true,
    },
    slotNumber: {
      type: Number,
      required: true,
      min: 1,
      max: 3,
    },
    matchedUserId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'UserProfile',
      required: false,
      default: null,
    },
    conversationId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Conversation',
      required: false,
      default: null,
    },
    distanceKm: {
      type: Number,
      required: true,
      min: 0,
      default: 0,
    },
    ageDifference: {
      type: Number,
      required: true,
      min: 0,
      default: 0,
    },
    matchScore: {
      type: Number,
      required: true,
      default: 0,
    },
    status: {
      type: String,
      enum: ['pending', 'awaiting_reciprocal', 'connected', 'cooldown'],
      default: 'pending',
      index: true,
    },
    cooldownUntil: {
      type: Date,
      default: null,
      index: true,
    },
    responseDeadline: {
      type: Date,
      default: null,
      index: true,
    },
  },
  {
    timestamps: true,
    versionKey: false,
  }
);

matchSchema.index({ viewerUserId: 1, slotNumber: 1 }, { unique: true, name: 'viewer_slot_unique_idx' });
matchSchema.index({ viewerUserId: 1, status: 1, cooldownUntil: 1 }, { name: 'viewer_status_cooldown_idx' });
matchSchema.index({ viewerUserId: 1, status: 1, responseDeadline: 1 }, { name: 'viewer_status_response_idx' });

module.exports = mongoose.model('Match', matchSchema);
