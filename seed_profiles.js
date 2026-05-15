const mongoose = require('mongoose');
const crypto = require('crypto');
const UserProfile = require('./user_profile.model');
const Auth = require('./auth.model');

const MONGODB_URI = process.env.MONGODB_URI || 'mongodb://127.0.0.1:27017/social_app';
const DEFAULT_PASSWORD = process.env.SEED_DEFAULT_PASSWORD || 'Resocial123';
const TARGET_EMAIL = (process.env.SEED_TARGET_EMAIL || '').trim().toLowerCase();
const TOTAL_FAKE_PROFILES = Math.max(Number(process.env.SEED_TOTAL || 120), 100);

const FIRST_NAMES = [
  'Marina', 'Rafael', 'Camila', 'Bruno', 'Juliana', 'Thiago', 'Aline', 'Fernando', 'Paula', 'Leonardo',
  'Renata', 'Gustavo', 'Larissa', 'Diego', 'Beatriz', 'Rodrigo', 'Natália', 'Vinicius', 'Amanda', 'Felipe',
  'Patrícia', 'Lucas', 'Carolina', 'Matheus', 'Bianca', 'André', 'Vanessa', 'Caio', 'Priscila', 'Eduardo',
  'Gabriela', 'Daniel', 'Tatiane', 'Henrique', 'Isabela', 'Murilo', 'Flávia', 'João', 'Luana', 'Pedro'
];

const LAST_NAMES = [
  'Alves', 'Nogueira', 'Freitas', 'Santos', 'Moraes', 'Pereira', 'Oliveira', 'Souza', 'Lima', 'Ribeiro',
  'Gomes', 'Carvalho', 'Martins', 'Barbosa', 'Teixeira', 'Fernandes', 'Rocha', 'Monteiro', 'Correia', 'Dias'
];

const PROFESSION_SNIPPETS = [
  'engenharia de software, backend, APIs e arquitetura de sistemas',
  'produto digital, discovery, UX e estratégia de crescimento',
  'marketing digital, conteúdo, branding e comunidades',
  'dados, analytics, BI e experimentação',
  'design de produto, pesquisa com usuários e interfaces',
  'pré-vendas, soluções consultivas e relacionamento com clientes',
  'people analytics, cultura, RH e desenvolvimento de pessoas',
  'vendas consultivas, tecnologia e expansão de contas',
  'customer success, onboarding, retenção e experiência do cliente',
  'operações, processos, automação e eficiência'
];

const INTEREST_SNIPPETS = [
  'interesse em colaboração entre áreas, inovação e projetos escaláveis',
  'curte aprender sobre startups, networking e novas tecnologias',
  'gosta de trocar ideias sobre carreira, comunidade e impacto',
  'busca conexões com pessoas que curtam tecnologia e criatividade',
  'se interessa por produtos sociais, experiências digitais e dados',
  'valoriza conversas sobre negócios, carreira e desenvolvimento pessoal',
  'tem foco em comunicação clara, construção de times e execução',
  'quer conhecer pessoas com objetivos parecidos e visão de longo prazo'
];

const HOBBY_SNIPPETS = [
  'café, leitura e trilhas urbanas',
  'corrida, cinema e podcasts',
  'praia, música e viagens curtas',
  'yoga, fotografia e culinária',
  'academia, séries e passeios ao ar livre',
  'games, restaurantes e shows',
  'bike, exposições e livros',
  'pilates, meditação e cafés especiais'
];

const SEEKING_OPTIONS = [
  ['amigos', 'networking'],
  ['romance'],
  ['amigos', 'romance'],
  ['networking'],
  ['amigos', 'roomates'],
  ['roomates', 'networking']
];

const GENDERS = ['masculino', 'feminino', 'agenero', 'outro'];

function hashPassword(password) {
  const salt = crypto.randomBytes(16).toString('hex');
  const hash = crypto.scryptSync(password, salt, 64).toString('hex');
  return `${salt}:${hash}`;
}

function slugify(value) {
  return String(value)
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-zA-Z0-9]/g, '')
    .toLowerCase();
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

function yearsAgo(years, monthOffset = 0, dayOffset = 0) {
  const date = new Date();
  date.setFullYear(date.getFullYear() - years);
  date.setMonth((date.getMonth() + monthOffset + 12) % 12);
  date.setDate(Math.min(28, Math.max(1, date.getDate() + dayOffset)));
  return date;
}

async function resolveTargetProfile() {
  if (TARGET_EMAIL) {
    const auth = await Auth.findOne({ email: TARGET_EMAIL }).lean();
    if (!auth) throw new Error(`Nenhum usuário encontrado para SEED_TARGET_EMAIL=${TARGET_EMAIL}`);
    const profile = await UserProfile.findById(auth.userId).lean();
    if (!profile) throw new Error('Usuário alvo encontrado em auth, mas perfil não encontrado.');
    return profile;
  }

  const latestAuth = await Auth.findOne({ status: 'active' }).sort({ createdAt: -1 }).lean();
  if (!latestAuth) {
    throw new Error('Nenhum usuário base encontrado. Cadastre pelo menos 1 usuário real antes de rodar o seed.');
  }

  const profile = await UserProfile.findById(latestAuth.userId).lean();
  if (!profile) {
    throw new Error('O usuário mais recente em auth não possui perfil correspondente.');
  }

  return profile;
}

function buildFakeProfile(baseProfile, index) {
  const city = baseProfile.location.city;
  const state = baseProfile.location.state;
  const country = baseProfile.location.country;
  const orientation = baseProfile.sexualOrientation;
  const baseAge = calculateAge(baseProfile.birthDate);
  const firstName = FIRST_NAMES[index % FIRST_NAMES.length];
  const lastName = LAST_NAMES[Math.floor(index / FIRST_NAMES.length) % LAST_NAMES.length];
  const cityToken = slugify(String(city).slice(0, 3));
  const uniqueToken = String(index + 1).padStart(3, '0');
  const username = `${slugify(firstName)}${slugify(lastName)}${cityToken}${uniqueToken}`;
  const email = `${username}@example.com`;
  const ageOffsetPattern = [-3, -2, -1, 0, 1, 2, 3, 4];
  const age = Math.max(18, baseAge + ageOffsetPattern[index % ageOffsetPattern.length]);
  const profession = PROFESSION_SNIPPETS[index % PROFESSION_SNIPPETS.length];
  const interest = INTEREST_SNIPPETS[(index * 3) % INTEREST_SNIPPETS.length];
  const hobbies = HOBBY_SNIPPETS[(index * 5) % HOBBY_SNIPPETS.length];
  const gender = GENDERS[index % GENDERS.length];
  const astrologyEnabled = index % 4 === 0;

  return {
    firstName,
    lastName,
    gender,
    birthDate: yearsAgo(age, index % 6, (index % 9) - 4),
    sexualOrientation: orientation,
    location: { city, state, country },
    email,
    username,
    seeking: SEEKING_OPTIONS[index % SEEKING_OPTIONS.length],
    hobbies: `${hobbies}.`,
    professionInterests: `Profissional com atuação em ${profession}; ${interest}.`,
    astrologyMatch: astrologyEnabled
      ? {
          enabled: true,
          birthTime: `${String(7 + (index % 12)).padStart(2, '0')}:${String((index * 7) % 60).padStart(2, '0')}`,
          birthPlace: `${city}, ${state}, ${country}`,
        }
      : { enabled: false },
    numerologyMatch: index % 2 === 0,
  };
}

async function upsertProfileAndAuth(profile) {
  const existing = await UserProfile.findOne({ $or: [{ email: profile.email }, { username: profile.username }] });
  if (existing) {
    return { action: 'skipped', profile: existing };
  }

  const createdProfile = await UserProfile.create(profile);
  await Auth.create({
    userId: createdProfile._id,
    email: profile.email,
    passwordHash: hashPassword(DEFAULT_PASSWORD),
    status: 'active',
  });

  return { action: 'created', profile: createdProfile };
}

async function main() {
  await mongoose.connect(MONGODB_URI);

  const baseProfile = await resolveTargetProfile();
  console.log(`Usuário base: ${baseProfile.firstName} ${baseProfile.lastName} (${baseProfile.email})`);
  console.log(`Cidade base: ${baseProfile.location.city} | orientação: ${baseProfile.sexualOrientation}`);
  console.log(`Gerando ${TOTAL_FAKE_PROFILES} perfis fake...`);

  const results = [];

  for (let index = 0; index < TOTAL_FAKE_PROFILES; index += 1) {
    const fakeProfile = buildFakeProfile(baseProfile, index);
    const result = await upsertProfileAndAuth(fakeProfile);
    results.push({
      action: result.action,
      email: result.profile.email,
      username: result.profile.username,
      name: `${result.profile.firstName} ${result.profile.lastName}`,
    });
  }

  const createdCount = results.filter((item) => item.action === 'created').length;
  const skippedCount = results.filter((item) => item.action === 'skipped').length;

  console.log(`Perfis criados: ${createdCount}`);
  console.log(`Perfis já existentes: ${skippedCount}`);
  console.table(results.slice(0, 20));
  console.log(`Senha padrão dos perfis fake: ${DEFAULT_PASSWORD}`);
  console.log('Próximo passo: faça login com seu usuário real e clique em "Combinar" na aba Match Atual.');
}

main()
  .catch((error) => {
    console.error('Erro ao popular perfis fake:', error.message);
    process.exitCode = 1;
  })
  .finally(async () => {
    await mongoose.disconnect();
  });
