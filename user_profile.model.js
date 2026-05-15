const mongoose = require('mongoose');

function normalizeForMatch(value = '') {
  return String(value || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

const userProfileSchema = new mongoose.Schema(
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
      lowercase: true,
      trim: true,
      maxlength: 160,
    },
    username: {
      type: String,
      required: true,
      unique: true,
      lowercase: true,
      trim: true,
      maxlength: 40,
      match: [/^[a-zA-Z0-9]+$/, 'Username deve conter apenas letras e números'],
    },
    photo: {
      dataUrl: {
        type: String,
        default: null,
      },
      mimeType: {
        type: String,
        default: null,
      },
      originalName: {
        type: String,
        default: null,
      },
    },
    seeking: {
      type: [String],
      required: true,
      validate: {
        validator: (value) => Array.isArray(value) && value.length > 0,
        message: 'Selecione ao menos uma opção em busca de.',
      },
      enum: ['amigos', 'roomates', 'romance', 'networking'],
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
        default: null,
      },
      birthPlace: {
        type: String,
        default: null,
      },
    },
    numerologyMatch: {
      type: Boolean,
      required: true,
      default: false,
    },
    matchingProfile: {
      cityNormalized: {
        type: String,
        default: '',
      },
      stateNormalized: {
        type: String,
        default: '',
      },
      countryNormalized: {
        type: String,
        default: '',
      },
      keywordText: {
        type: String,
        default: '',
      },
    },
    matchState: {
      hasInitiatedMatching: {
        type: Boolean,
        required: true,
        default: false,
      },
    },
  },
  {
    timestamps: true,
    versionKey: false,
  }
);

userProfileSchema.index(
  { 'matchingProfile.keywordText': 'text' },
  {
    name: 'profile_text_match_idx',
    weights: {
      'matchingProfile.keywordText': 8,
    },
  }
);
userProfileSchema.index(
  { 'matchingProfile.cityNormalized': 1, sexualOrientation: 1, birthDate: 1 },
  { name: 'profile_compound_match_idx' }
);
userProfileSchema.index(
  { 'matchingProfile.stateNormalized': 1, 'matchingProfile.countryNormalized': 1, birthDate: 1 },
  { name: 'profile_geo_fallback_idx' }
);

userProfileSchema.pre('validate', function preValidate(next) {
  this.matchingProfile = {
    cityNormalized: normalizeForMatch(this.location?.city),
    stateNormalized: normalizeForMatch(this.location?.state),
    countryNormalized: normalizeForMatch(this.location?.country),
    keywordText: [this.professionInterests, this.hobbies]
      .map((item) => normalizeForMatch(item))
      .filter(Boolean)
      .join(' '),
  };

  if (this.astrologyMatch?.enabled) {
    if (!this.astrologyMatch.birthTime || !this.astrologyMatch.birthPlace) {
      return next(new Error('Hora e local de nascimento são obrigatórios quando match astral está ativo.'));
    }
  }

  next();
});

module.exports = mongoose.model('UserProfile', userProfileSchema);
