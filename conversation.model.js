const mongoose = require('mongoose');

const conversationSchema = new mongoose.Schema(
  {
    participants: {
      type: [{ type: mongoose.Schema.Types.ObjectId, ref: 'UserProfile' }],
      validate: {
        validator(values) {
          return Array.isArray(values) && values.length >= 2;
        },
        message: 'A conversa precisa ter pelo menos dois participantes.',
      },
      index: true,
    },
    lastMessagePreview: {
      type: String,
      trim: true,
      maxlength: 240,
      default: '',
    },
    lastMessageAt: {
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

module.exports = mongoose.model('Conversation', conversationSchema);
