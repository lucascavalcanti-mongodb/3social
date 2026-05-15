const mongoose = require('mongoose');

const userSchema = new mongoose.Schema(
  {
    firstName: {
      type: String,
      required: true,
      trim: true,
      maxlength: 80,
    },
    lastName: {
      type: String,
      required: true,
      trim: true,
      maxlength: 80,
    },
    gender: {
      type: String,
      required: true,
      enum: ['masculino', 'feminino', 'agenero', 'outro'],
    },
    birthDate: {
      type: Date,
      required: true,
    },
    sexualOrientation: {
      type: String,
      required: true,
      enum: ['heterossexual', 'homossexual', 'bissexual', 'assexual', 'demissexual'],
    },
    location: {
      city: {
        type: String,
        required: true,
        trim: true,
        maxlength: 120,
      },
      state: {
        type: String,
        required: true,
        trim: true,
        maxlength: 120,
      },
      country: {
        type: String,
        required: true,
        trim: true,
        maxlength: 120,
      },
    },
    email: {
      type: String,
      required: true,
      unique: true,
      trim: true,
      lowercase: true,
      maxlength: 254,
      match: [/^[^\s@]+@[^\s@]+\.[^\s@]+$/, 'E-mail inválido'],
    },
    username: {
      type: String,
      required: true,
      unique: true,
      trim: true,
      lowercase: true,
      minlength: 3,
      maxlength: 30,
      match: [/^[a-zA-Z0-9]+$/, 'Username deve conter apenas letras e números'],
    },
    passwordHash: {
      type: String,
      required: true,
    },
    seeking: {
      type: [String],
      required: true,
      validate: {
        validator(values) {
          const allowed = ['amigos', 'roomates', 'romance', 'networking'];
          return Array.isArray(values) && values.length > 0 && values.every((value) => allowed.includes(value));
        },
        message: 'Selecione ao menos uma opção válida em “Em busca de:”',
      },
    },
    hobbies: {
      type: String,
      required: true,
      trim: true,
      maxlength: 240,
    },
    professionInterests: {
      type: String,
      required: true,
      trim: true,
      maxlength: 240,
    },
    astrologyMatch: {
      enabled: {
        type: Boolean,
        required: true,
        default: false,
      },
      birthTime: {
        type: String,
        validate: {
          validator(value) {
            if (!value) return true;
            return /^([01]\d|2[0-3]):([0-5]\d)$/.test(value);
          },
          message: 'Hora de nascimento deve estar no formato HH:mm',
        },
      },
      birthPlace: {
        type: String,
        trim: true,
        maxlength: 180,
      },
    },
    numerologyMatch: {
      type: Boolean,
      required: true,
      default: false,
    },
  },
  {
    timestamps: true,
    versionKey: false,
  }
);

userSchema.pre('validate', function preValidate(next) {
  if (this.astrologyMatch?.enabled) {
    if (!this.astrologyMatch.birthTime || !this.astrologyMatch.birthPlace) {
      return next(new Error('Hora e local de nascimento são obrigatórios quando match astral está ativo.'));
    }
  } else if (this.astrologyMatch) {
    this.astrologyMatch.birthTime = undefined;
    this.astrologyMatch.birthPlace = undefined;
  }

  next();
});

module.exports = mongoose.model('User', userSchema);
