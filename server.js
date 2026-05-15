const express = require('express');
const mongoose = require('mongoose');
const cors = require('cors');
const crypto = require('crypto');
const UserProfile = require('./user_profile.model');
const Auth = require('./auth.model');
const Match = require('./match.model');
const Conversation = require('./conversation.model');
const Message = require('./message.model');

const app = express();
const PORT = process.env.PORT || 3000;
const MONGODB_URI = process.env.MONGODB_URI || 'mongodb://127.0.0.1:27017/social_app';
const MATCH_LIMIT = 3;
const MATCH_SLOT_NUMBERS = [1, 2, 3];
const AGE_SEARCH_STEPS = [2, 4, 7];
const CITY_WEIGHT = 60;
const ORIENTATION_WEIGHT = 30;
const TEXT_WEIGHT = 8;
const AGE_WEIGHT = 5;
const COOLDOWN_MS = 24 * 60 * 60 * 1000;

app.use(cors());
app.use(express.json({ limit: '15mb' }));

function isAlphaNumeric(value) {
  return /^[a-zA-Z0-9]+$/.test(value);
}

function hashPassword(password) {
  const salt = crypto.randomBytes(16).toString('hex');
  const hash = crypto.scryptSync(password, salt, 64).toString('hex');
  return `${salt}:${hash}`;
}

function verifyPassword(password, passwordHash) {
  const [salt, storedHash] = String(passwordHash).split(':');
  if (!salt || !storedHash) return false;
  const computedHash = crypto.scryptSync(password, salt, 64).toString('hex');
  return crypto.timingSafeEqual(Buffer.from(storedHash, 'hex'), Buffer.from(computedHash, 'hex'));
}

function calculateAge(birthDate) {
  const today = new Date();
  const birthday = new Date(birthDate);
  let age = today.getFullYear() - birthday.getFullYear();
  const monthDiff = today.getMonth() - birthday.getMonth();
  const dayDiff = today.getDate() - birthday.getDate();
  if (monthDiff < 0 || (monthDiff === 0 && dayDiff < 0)) age -= 1;
  return age;
}

function isValidPhotoDataUrl(dataUrl = '') {
  return /^data:image\/(png|jpe?g|webp);base64,/.test(dataUrl);
}

function normalizeForMatch(value = '') {
  return String(value || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function normalizeSearchTerms(value = '') {
  return normalizeForMatch(value)
    .split(/\s+/)
    .filter((term) => term.length >= 3)
    .filter((term, index, array) => array.indexOf(term) === index)
    .slice(0, 12);
}

function buildKeywordText(profile) {
  return [profile.professionInterests, profile.hobbies]
    .map((item) => normalizeForMatch(item))
    .filter(Boolean)
    .join(' ')
    .trim();
}

function buildTextSearchQuery(profile) {
  return normalizeSearchTerms(buildKeywordText(profile)).join(' ').trim();
}

function countSharedTerms(baseTerms, candidateTerms) {
  if (!baseTerms.size || !candidateTerms.size) return 0;
  let count = 0;
  for (const term of baseTerms) {
    if (candidateTerms.has(term)) count += 1;
  }
  return count;
}

function getBirthDateRangeForAge(targetAge, tolerance) {
  const now = new Date();
  const minAge = Math.max(18, targetAge - tolerance);
  const maxAge = targetAge + tolerance;
  const earliestBirthDate = new Date(now.getFullYear() - maxAge - 1, now.getMonth(), now.getDate() + 1);
  const latestBirthDate = new Date(now.getFullYear() - minAge, now.getMonth(), now.getDate());
  return {
    $gte: earliestBirthDate,
    $lte: latestBirthDate,
  };
}

function estimateDistanceKm(ageDifference, rankIndex) {
  return Math.max(1, ageDifference + rankIndex + 1);
}

function createProfilePayload(profile) {
  return {
    userId: profile._id,
    firstName: profile.firstName,
    lastName: profile.lastName,
    age: calculateAge(profile.birthDate),
    birthDate: profile.birthDate,
    gender: profile.gender,
    sexualOrientation: profile.sexualOrientation,
    location: profile.location,
    email: profile.email,
    username: profile.username,
    photo: profile.photo,
    seeking: profile.seeking,
    hobbies: profile.hobbies,
    professionInterests: profile.professionInterests,
    astrologyMatch: profile.astrologyMatch,
    numerologyMatch: profile.numerologyMatch,
  };
}

async function resolveConnectionSummary(conversation, currentUserId) {
  const otherParticipantId = String(conversation.participants.find((id) => String(id) !== String(currentUserId)) || '');
  const otherProfile = otherParticipantId ? await UserProfile.findById(otherParticipantId).lean() : null;

  return {
    conversationId: conversation._id,
    otherUser: otherProfile ? createProfilePayload(otherProfile) : null,
    lastMessagePreview: conversation.lastMessagePreview || '',
    lastMessageAt: conversation.lastMessageAt,
  };
}

function buildEmptyMatchSlots() {
  return MATCH_SLOT_NUMBERS.map((slotNumber) => ({ slotNumber, state: 'empty' }));
}

async function buildMatchSlotsForUser(userId) {
  const profileMatchState = await UserProfile.findById(userId).select('matchState').lean();
  if (!profileMatchState) {
    throw new Error('Perfil não encontrado.');
  }

  if (!profileMatchState.matchState?.hasInitiatedMatching) {
    return buildEmptyMatchSlots();
  }

  const now = new Date();
  const records = await Match.find({ viewerUserId: userId }).sort({ slotNumber: 1 }).lean();
  const bySlot = new Map(records.map((record) => [record.slotNumber, record]));
  const slots = [];

  for (const slotNumber of MATCH_SLOT_NUMBERS) {
    const record = bySlot.get(slotNumber);

    if (!record) {
      slots.push({ slotNumber, state: 'empty' });
      continue;
    }

    if (record.status === 'cooldown') {
      if (record.cooldownUntil && new Date(record.cooldownUntil) > now) {
        slots.push({
          slotNumber,
          state: 'cooldown',
          matchId: record._id,
          cooldownUntil: record.cooldownUntil,
        });
      } else {
        slots.push({ slotNumber, state: 'empty' });
      }
      continue;
    }

    if (record.matchedUserId && ['pending', 'awaiting_reciprocal', 'connected'].includes(record.status)) {
      const matchedProfile = await UserProfile.findById(record.matchedUserId).lean();
      if (!matchedProfile) {
        slots.push({ slotNumber, state: 'empty' });
        continue;
      }

      slots.push({
        slotNumber,
        state: record.status,
        matchId: record._id,
        conversationId: record.conversationId || null,
        responseDeadline: record.responseDeadline || null,
        profile: {
          ...createProfilePayload(matchedProfile),
          distanceKm: record.distanceKm,
          matchScore: record.matchScore,
        },
      });
      continue;
    }

    slots.push({ slotNumber, state: 'empty' });
  }

  return slots;
}

async function findOrCreateConversation(userId, matchedUserId) {
  let conversation = await Conversation.findOne({
    participants: { $all: [userId, matchedUserId], $size: 2 },
  });

  if (!conversation) {
    conversation = await Conversation.create({
      participants: [userId, matchedUserId],
      lastMessagePreview: '',
      lastMessageAt: null,
    });
  }

  return conversation;
}

async function rankCandidatesForUser(profile, limit, excludedUserIds = new Set()) {
  const userAge = calculateAge(profile.birthDate);
  const textQuery = buildTextSearchQuery(profile);
  const profileTerms = new Set(normalizeSearchTerms(buildKeywordText(profile)));
  const profileCity = normalizeForMatch(profile.matchingProfile?.cityNormalized || profile.location?.city);
  const profileState = normalizeForMatch(profile.matchingProfile?.stateNormalized || profile.location?.state);
  const profileCountry = normalizeForMatch(profile.matchingProfile?.countryNormalized || profile.location?.country);
  const candidateMap = new Map();

  const strategies = [
    { locationScope: 'city', requireOrientation: true, useText: true, fetchLimit: 120 },
    { locationScope: 'city', requireOrientation: true, useText: false, fetchLimit: 120 },
    { locationScope: 'city', requireOrientation: false, useText: true, fetchLimit: 120 },
    { locationScope: 'state', requireOrientation: true, useText: true, fetchLimit: 160 },
    { locationScope: 'state', requireOrientation: false, useText: true, fetchLimit: 160 },
    { locationScope: 'country', requireOrientation: true, useText: true, fetchLimit: 200 },
    { locationScope: 'country', requireOrientation: false, useText: false, fetchLimit: 220 },
  ];

  for (const tolerance of AGE_SEARCH_STEPS) {
    for (const strategy of strategies) {
      const query = {
        _id: { $ne: profile._id },
        birthDate: getBirthDateRangeForAge(userAge, tolerance),
      };

      if (strategy.requireOrientation) {
        query.sexualOrientation = profile.sexualOrientation;
      }

      if (strategy.useText && textQuery) {
        query.$text = { $search: textQuery };
      }

      const projection = strategy.useText && textQuery ? { score: { $meta: 'textScore' } } : {};
      const sort = strategy.useText && textQuery ? { score: { $meta: 'textScore' }, updatedAt: -1 } : { updatedAt: -1 };
      const candidates = await UserProfile.find(query, projection).sort(sort).limit(strategy.fetchLimit).lean();

      for (const candidate of candidates) {
        const candidateId = String(candidate._id);
        if (candidateId === String(profile._id)) continue;
        if (excludedUserIds.has(candidateId)) continue;

        const candidateCity = normalizeForMatch(candidate.matchingProfile?.cityNormalized || candidate.location?.city);
        const candidateState = normalizeForMatch(candidate.matchingProfile?.stateNormalized || candidate.location?.state);
        const candidateCountry = normalizeForMatch(candidate.matchingProfile?.countryNormalized || candidate.location?.country);

        const sameCity = Boolean(profileCity && candidateCity && profileCity === candidateCity);
        const sameState = Boolean(profileState && candidateState && profileState === candidateState);
        const sameCountry = Boolean(profileCountry && candidateCountry && profileCountry === candidateCountry);

        if (strategy.locationScope === 'city' && !sameCity) continue;
        if (strategy.locationScope === 'state' && !(sameState && sameCountry)) continue;
        if (strategy.locationScope === 'country' && !sameCountry) continue;

        const candidateTerms = new Set(
          normalizeSearchTerms(candidate.matchingProfile?.keywordText || buildKeywordText(candidate))
        );
        const sharedTerms = countSharedTerms(profileTerms, candidateTerms);
        const ageDifference = Math.abs(calculateAge(candidate.birthDate) - userAge);
        const textScore = Number(candidate.score || 0);
        const orientationScore = profile.sexualOrientation === candidate.sexualOrientation ? ORIENTATION_WEIGHT : 0;
        const locationScore = sameCity ? CITY_WEIGHT : sameState ? 18 : sameCountry ? 9 : 0;
        const sharedTermScore = sharedTerms * 6;
        const matchScore = locationScore + orientationScore + textScore * TEXT_WEIGHT + sharedTermScore - ageDifference * AGE_WEIGHT;

        const previous = candidateMap.get(candidateId);
        if (!previous || matchScore > previous.matchScore) {
          candidateMap.set(candidateId, { candidate, ageDifference, matchScore });
        }
      }

      if (candidateMap.size >= limit) break;
    }

    if (candidateMap.size >= limit) break;
  }

  return [...candidateMap.values()]
    .sort((a, b) => b.matchScore - a.matchScore || a.ageDifference - b.ageDifference)
    .slice(0, limit);
}

async function fillSpecificMatchSlots(userId, slotNumbers, options = {}) {
  const { skipReconcile = false } = options;
  if (!Array.isArray(slotNumbers) || !slotNumbers.length) {
    return buildMatchSlotsForUser(userId);
  }

  if (!skipReconcile) {
    await reconcileUserMatches(userId, { skipRefill: true });
  }

  const profile = await UserProfile.findById(userId).lean();
  if (!profile) {
    throw new Error('Perfil não encontrado.');
  }

  const normalizedSlots = [...new Set(slotNumbers.map((slot) => Number(slot)).filter((slot) => MATCH_SLOT_NUMBERS.includes(slot)))].sort((a, b) => a - b);
  if (!normalizedSlots.length) {
    return buildMatchSlotsForUser(userId);
  }

  const existingMatches = await Match.find({ viewerUserId: userId }).lean();
  const excludedUserIds = new Set(
    existingMatches
      .filter((item) => item.matchedUserId)
      .map((item) => String(item.matchedUserId))
  );

  const selected = await rankCandidatesForUser(profile, normalizedSlots.length, excludedUserIds);

  await Promise.all(
    normalizedSlots.map(async (slotNumber, index) => {
      const item = selected[index];
      if (!item) {
        await Match.deleteOne({ viewerUserId: userId, slotNumber });
        return;
      }

      await Match.findOneAndUpdate(
        { viewerUserId: userId, slotNumber },
        {
          $set: {
            matchedUserId: item.candidate._id,
            conversationId: null,
            distanceKm: estimateDistanceKm(item.ageDifference, index),
            ageDifference: item.ageDifference,
            matchScore: item.matchScore,
            status: 'pending',
            cooldownUntil: null,
            responseDeadline: null,
          },
        },
        { upsert: true, new: true, setDefaultsOnInsert: true }
      );
    })
  );

  return buildMatchSlotsForUser(userId);
}

async function regenerateSlotsAfterDecision(userId, slotNumbers) {
  const normalizedSlots = [...new Set(slotNumbers.map((slot) => Number(slot)).filter((slot) => MATCH_SLOT_NUMBERS.includes(slot)))];
  if (!normalizedSlots.length) return buildMatchSlotsForUser(userId);
  await Match.deleteMany({ viewerUserId: userId, slotNumber: { $in: normalizedSlots } });
  return fillSpecificMatchSlots(userId, normalizedSlots, { skipReconcile: true });
}

async function updateConnectedState(match, reciprocalMatch, conversationId) {
  const conversationObjectId = conversationId?._id || conversationId || null;
  match.status = 'connected';
  match.responseDeadline = null;
  match.cooldownUntil = null;
  match.conversationId = conversationObjectId;
  await match.save();

  if (reciprocalMatch) {
    reciprocalMatch.status = 'connected';
    reciprocalMatch.responseDeadline = null;
    reciprocalMatch.cooldownUntil = null;
    reciprocalMatch.conversationId = conversationObjectId;
    await reciprocalMatch.save();
  }
}

async function reconcileUserMatches(userId, options = {}) {
  const { skipRefill = false } = options;
  const now = new Date();
  const matches = await Match.find({ viewerUserId: userId }).sort({ slotNumber: 1 });
  const expiredCooldownIds = [];
  const expiredAwaitingSlots = [];

  for (const match of matches) {
    if (match.status === 'cooldown') {
      if (match.cooldownUntil && new Date(match.cooldownUntil) <= now) {
        expiredCooldownIds.push(match._id);
      }
      continue;
    }

    if (match.status === 'awaiting_reciprocal' && match.matchedUserId) {
      const reciprocalMatch = await Match.findOne({
        viewerUserId: match.matchedUserId,
        matchedUserId: userId,
      });

      if (reciprocalMatch && ['awaiting_reciprocal', 'connected'].includes(reciprocalMatch.status)) {
        const conversation = await findOrCreateConversation(userId, match.matchedUserId);
        await updateConnectedState(match, reciprocalMatch, conversation._id);
        continue;
      }

      if (match.responseDeadline && new Date(match.responseDeadline) <= now) {
        expiredAwaitingSlots.push(match.slotNumber);
      }
    }
  }

  if (expiredCooldownIds.length) {
    await Match.deleteMany({ _id: { $in: expiredCooldownIds } });
  }

  if (expiredAwaitingSlots.length) {
    if (skipRefill) {
      await Match.deleteMany({ viewerUserId: userId, slotNumber: { $in: expiredAwaitingSlots } });
    } else {
      await regenerateSlotsAfterDecision(userId, expiredAwaitingSlots);
    }
  }
}

async function applyCooldownToMatch(matchId, userId) {
  const match = await Match.findOne({ _id: matchId, viewerUserId: userId });
  if (!match) {
    throw new Error('Slot de match não encontrado para este usuário.');
  }

  match.status = 'cooldown';
  match.cooldownUntil = new Date(Date.now() + COOLDOWN_MS);
  match.responseDeadline = null;
  match.conversationId = null;
  await match.save();

  return buildMatchSlotsForUser(userId);
}

async function generateMatchesForUser(userId) {
  const profile = await UserProfile.findById(userId).select('matchState').lean();
  if (!profile) {
    throw new Error('Perfil não encontrado.');
  }

  if (!profile.matchState?.hasInitiatedMatching) {
    await Match.deleteMany({ viewerUserId: userId });
    await UserProfile.updateOne(
      { _id: userId },
      { $set: { 'matchState.hasInitiatedMatching': true } }
    );
  }

  await reconcileUserMatches(userId);
  const currentSlots = await buildMatchSlotsForUser(userId);
  const availableSlotNumbers = currentSlots
    .filter((slot) => slot.state === 'empty')
    .map((slot) => slot.slotNumber);

  if (!availableSlotNumbers.length) {
    return currentSlots;
  }

  return fillSpecificMatchSlots(userId, availableSlotNumbers, { skipReconcile: true });
}

async function loadDashboardData(userId) {
  await reconcileUserMatches(userId);
  const profile = await UserProfile.findById(userId).lean();

  if (!profile) {
    throw new Error('Perfil não encontrado.');
  }

  const conversations = await Conversation.find({ participants: userId })
    .sort({ lastMessageAt: -1, updatedAt: -1 })
    .lean();

  const connections = await Promise.all(
    conversations.map((conversation) => resolveConnectionSummary(conversation, userId))
  );

  return {
    profile: {
      userId: profile._id,
      firstName: profile.firstName,
      lastName: profile.lastName,
      age: calculateAge(profile.birthDate),
      birthDate: profile.birthDate,
      gender: profile.gender,
      sexualOrientation: profile.sexualOrientation,
      location: profile.location,
      email: profile.email,
      username: profile.username,
      photo: profile.photo,
      seeking: profile.seeking,
      hobbies: profile.hobbies,
      professionInterests: profile.professionInterests,
      astrologyMatch: profile.astrologyMatch,
      numerologyMatch: profile.numerologyMatch,
    },
    matchSlots: await buildMatchSlotsForUser(userId),
    connections: connections.filter((item) => item.otherUser),
  };
}

app.get('/api/health', (_req, res) => {
  res.json({ ok: true });
});

app.get('/api/users/check-username', async (req, res) => {
  try {
    const username = String(req.query.username || '').trim().toLowerCase();

    if (!username || !isAlphaNumeric(username)) {
      return res.status(400).json({
        available: false,
        message: 'Informe um nome de usuário válido contendo apenas letras e números.',
      });
    }

    const existingProfile = await UserProfile.findOne({ username }).lean();

    return res.json({
      available: !existingProfile,
      message: existingProfile ? 'Nome de usuário já existe.' : 'Nome de usuário disponível.',
    });
  } catch (error) {
    return res.status(500).json({
      available: false,
      message: 'Erro ao verificar o nome de usuário.',
      error: error.message,
    });
  }
});

app.post('/api/users/register', async (req, res) => {
  try {
    const payload = req.body;

    if (payload.email !== payload.emailConfirmation) {
      return res.status(400).json({ message: 'Os e-mails informados não conferem.' });
    }

    if (payload.password !== payload.passwordConfirmation) {
      return res.status(400).json({ message: 'As senhas informadas não conferem.' });
    }

    if (!payload.password || String(payload.password).length < 8) {
      return res.status(400).json({ message: 'A senha deve ter pelo menos 8 caracteres.' });
    }

    if (!isAlphaNumeric(payload.username || '')) {
      return res.status(400).json({ message: 'O nome de usuário deve conter apenas letras e números.' });
    }

    if (payload.photo && !isValidPhotoDataUrl(payload.photo.dataUrl || '')) {
      return res.status(400).json({ message: 'Envie uma foto válida em PNG, JPG ou WEBP.' });
    }

    const username = String(payload.username).trim().toLowerCase();
    const email = String(payload.email).trim().toLowerCase();

    const existingProfile = await UserProfile.findOne({
      $or: [{ username }, { email }],
    }).lean();

    if (existingProfile) {
      const conflictField = existingProfile.username === username ? 'nome de usuário' : 'e-mail';
      return res.status(409).json({ message: `Já existe um cadastro com este ${conflictField}.` });
    }

    const profilePayload = {
      firstName: payload.firstName,
      lastName: payload.lastName,
      gender: payload.gender,
      birthDate: payload.birthDate,
      sexualOrientation: payload.sexualOrientation,
      location: payload.location,
      email,
      username,
      seeking: payload.seeking,
      hobbies: payload.hobbies,
      professionInterests: payload.professionInterests,
      astrologyMatch: payload.astrologyMatch,
      numerologyMatch: Boolean(payload.numerologyMatch),
    };

    if (payload.photo?.dataUrl) {
      profilePayload.photo = payload.photo;
    }

    const profile = await UserProfile.create(profilePayload);

    await Auth.create({
      userId: profile._id,
      email,
      passwordHash: hashPassword(String(payload.password)),
    });

    return res.status(201).json({
      message: 'Cadastro realizado com sucesso.',
      userId: profile._id,
    });
  } catch (error) {
    if (error?.code === 11000) {
      const duplicatedField = Object.keys(error.keyPattern || {})[0] || 'campo';
      return res.status(409).json({ message: `Valor duplicado para ${duplicatedField}.` });
    }

    return res.status(400).json({
      message: 'Não foi possível concluir o cadastro.',
      error: error.message,
    });
  }
});

app.post('/api/auth/login', async (req, res) => {
  try {
    const email = String(req.body.email || '').trim().toLowerCase();
    const password = String(req.body.password || '');

    if (!email || !password) {
      return res.status(400).json({ message: 'Informe e-mail e senha.' });
    }

    const auth = await Auth.findOne({ email, status: 'active' }).lean();

    if (!auth || !verifyPassword(password, auth.passwordHash)) {
      return res.status(401).json({ message: 'Credenciais inválidas.' });
    }

    await Auth.updateOne({ _id: auth._id }, { $set: { lastLoginAt: new Date() } });

    return res.json({
      message: 'Login realizado com sucesso.',
      userId: auth.userId,
      email: auth.email,
    });
  } catch (error) {
    return res.status(500).json({
      message: 'Erro ao realizar login.',
      error: error.message,
    });
  }
});

app.post('/api/matches/combine/:userId', async (req, res) => {
  try {
    const { userId } = req.params;
    const beforeSlots = await buildMatchSlotsForUser(userId);
    const beforeOpenCount = beforeSlots.filter((slot) => slot.state === 'empty').length;
    const matchSlots = await generateMatchesForUser(userId);
    const createdCount = Math.min(beforeOpenCount, matchSlots.filter((slot) => slot.state === 'pending').length);

    return res.json({
      message: createdCount
        ? 'Perfis combinados com sucesso. Analise os três slots disponíveis.'
        : 'Todos os slots já estão ocupados, aguardando resposta ou em cooldown. Aguarde para tentar novos matches.',
      matchSlots,
    });
  } catch (error) {
    return res.status(400).json({
      message: 'Não foi possível combinar os perfis.',
      error: error.message,
    });
  }
});

app.post('/api/matches/:matchId/accept', async (req, res) => {
  try {
    const { matchId } = req.params;
    const { userId } = req.body;
    const match = await Match.findOne({ _id: matchId, viewerUserId: userId });

    if (!match || !match.matchedUserId || !['pending', 'awaiting_reciprocal', 'connected'].includes(match.status)) {
      return res.status(404).json({ message: 'Match disponível não encontrado para aceitar.' });
    }

    const conversation = await findOrCreateConversation(userId, match.matchedUserId);
    const reciprocalMatch = await Match.findOne({
      viewerUserId: match.matchedUserId,
      matchedUserId: userId,
    });

    let message = 'Você aceitou este perfil. Agora aguardamos a outra pessoa te aceitar em até 24 horas.';

    if (reciprocalMatch && ['awaiting_reciprocal', 'connected'].includes(reciprocalMatch.status)) {
      await updateConnectedState(match, reciprocalMatch, conversation._id);
      message = 'Conexão confirmada. O chat já está disponível para os dois perfis.';
    } else {
      match.status = 'awaiting_reciprocal';
      match.responseDeadline = new Date(Date.now() + COOLDOWN_MS);
      match.cooldownUntil = null;
      match.conversationId = conversation._id;
      await match.save();
    }

    const otherProfile = await UserProfile.findById(match.matchedUserId).lean();

    return res.json({
      message,
      conversationId: conversation._id,
      slotNumber: match.slotNumber,
      matchId: match._id,
      state: match.status,
      otherUser: otherProfile ? createProfilePayload(otherProfile) : null,
      matchSlots: await buildMatchSlotsForUser(userId),
    });
  } catch (error) {
    return res.status(400).json({
      message: 'Não foi possível aceitar o match.',
      error: error.message,
    });
  }
});

app.post('/api/matches/:matchId/reject', async (req, res) => {
  try {
    const { matchId } = req.params;
    const { userId } = req.body;
    const match = await Match.findOne({ _id: matchId, viewerUserId: userId });

    if (!match) {
      return res.status(404).json({ message: 'Match não encontrado para recusar.' });
    }

    if (match.matchedUserId) {
      const reciprocalWaitingSlots = await Match.find({
        viewerUserId: match.matchedUserId,
        matchedUserId: userId,
        status: 'awaiting_reciprocal',
      }).lean();

      if (reciprocalWaitingSlots.length) {
        await regenerateSlotsAfterDecision(
          match.matchedUserId,
          reciprocalWaitingSlots.map((item) => item.slotNumber)
        );
      }
    }

    const matchSlots = await applyCooldownToMatch(matchId, userId);

    return res.json({
      message: 'Perfil recusado. Esse slot ficará indisponível por 24 horas.',
      matchSlots,
    });
  } catch (error) {
    return res.status(400).json({
      message: 'Não foi possível recusar o match.',
      error: error.message,
    });
  }
});

app.post('/api/matches/:matchId/cooldown', async (req, res) => {
  try {
    const { matchId } = req.params;
    const { userId } = req.body;
    const matchSlots = await applyCooldownToMatch(matchId, userId);

    return res.json({
      message: 'O slot entrou em cooldown de 24 horas.',
      matchSlots,
    });
  } catch (error) {
    return res.status(400).json({
      message: 'Não foi possível iniciar o cooldown do slot.',
      error: error.message,
    });
  }
});

app.get('/api/dashboard/:userId', async (req, res) => {
  try {
    const dashboard = await loadDashboardData(req.params.userId);
    return res.json(dashboard);
  } catch (error) {
    return res.status(500).json({
      message: 'Erro ao carregar a página inicial.',
      error: error.message,
    });
  }
});

app.get('/api/conversations/:conversationId', async (req, res) => {
  try {
    const { conversationId } = req.params;
    const { userId } = req.query;

    const conversation = await Conversation.findById(conversationId).lean();

    if (!conversation) {
      return res.status(404).json({ message: 'Conversa não encontrada.' });
    }

    const isParticipant = conversation.participants.some((participantId) => String(participantId) === String(userId));
    if (!isParticipant) {
      return res.status(403).json({ message: 'Acesso negado a esta conversa.' });
    }

    const summary = await resolveConnectionSummary(conversation, userId);
    const messages = await Message.find({ conversationId }).sort({ createdAt: 1 }).lean();

    return res.json({
      conversationId: conversation._id,
      otherUser: summary.otherUser,
      messages: messages.map((message) => ({
        messageId: message._id,
        senderUserId: message.senderUserId,
        body: message.body,
        createdAt: message.createdAt,
      })),
    });
  } catch (error) {
    return res.status(500).json({
      message: 'Erro ao abrir a conversa.',
      error: error.message,
    });
  }
});

app.post('/api/conversations/:conversationId/messages', async (req, res) => {
  try {
    const { conversationId } = req.params;
    const { userId, body } = req.body;

    const conversation = await Conversation.findById(conversationId);
    if (!conversation) {
      return res.status(404).json({ message: 'Conversa não encontrada.' });
    }

    const isParticipant = conversation.participants.some((participantId) => String(participantId) === String(userId));
    if (!isParticipant) {
      return res.status(403).json({ message: 'Acesso negado a esta conversa.' });
    }

    const message = await Message.create({
      conversationId,
      senderUserId: userId,
      body: String(body || '').trim(),
      readBy: [userId],
    });

    conversation.lastMessagePreview = message.body.slice(0, 240);
    conversation.lastMessageAt = message.createdAt;
    await conversation.save();

    return res.status(201).json({
      message: 'Mensagem enviada com sucesso.',
      payload: {
        messageId: message._id,
        senderUserId: message.senderUserId,
        body: message.body,
        createdAt: message.createdAt,
      },
    });
  } catch (error) {
    return res.status(400).json({
      message: 'Não foi possível enviar a mensagem.',
      error: error.message,
    });
  }
});

async function start() {
  try {
    await mongoose.connect(MONGODB_URI);
    await Promise.all([
      UserProfile.syncIndexes(),
      Match.syncIndexes(),
      Auth.syncIndexes(),
      Conversation.syncIndexes(),
      Message.syncIndexes(),
    ]);
    app.listen(PORT, () => {
      console.log(`API online em http://localhost:${PORT}`);
    });
  } catch (error) {
    console.error('Falha ao conectar no MongoDB:', error.message);
    process.exit(1);
  }
}

start();
