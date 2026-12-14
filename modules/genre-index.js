/*
 * EvenBetterGlitchwave - Searchable genre index
 *
 * glitchwave.com/games/genre/ as rows - genres on the left, descriptors on
 * the right - with big top-level cards and a "Show N subgenres" toggle that
 * opens the whole family underneath. Search every genre and descriptor,
 * sort options, real links (middle/Ctrl-click for new tabs), and rows for
 * the parentless genres the site doesn't list (Dungeon crawler, Maze,
 * Upgrade, User generated content).
 *
 * Ported from the userscript "Glitchwave: Searchable Genre Index" 2.3.0
 * by Adam Whiteley. MIT licence.
 */

(async () => {
  'use strict';

  // Only the index page itself - don't make every genre page wait.
  if (!/^\/games\/genre\/?$/.test(location.pathname)) return;

  // Settings, on/off and the duplicate-copy check: see ebgw-common.js.
  const S = await window.EBGW.start('genre-index');
  if (!S) return;

  /* ------------------------------------------------------------------ *
   * Options (the first two are set on the extension's options page)
   * ------------------------------------------------------------------ */

  // Fetch a genre's own page when its row is opened, for the real nested
  // subgenre tree (and the description of the added parentless genres).
  // One request per genre, spaced out, cached for a week.
  const FETCH_PAGES = S.fetchPages;
  const PAGE_CACHE_KEY = 'gwi.page.v1';
  const PAGE_CACHE_TTL_MS = 7 * 24 * 60 * 60 * 1000;
  const REQUEST_DELAY_MS = 600;

  // How many search results to list at most.
  const MAX_RESULTS = S.maxResults;

  const STORE_KEY = 'gwi.settings.v2';

  // Terms whose URL slug isn't simply the name lower-cased and hyphenated.
  // Keys are lower-case names.
  const SLUG_OVERRIDES = {
    'martial arts': 'martial-arts.f1'
  };

  /* ------------------------------------------------------------------ *
   * Page guard
   * ------------------------------------------------------------------ */

  if (!/^\/games\/genre\/?$/.test(location.pathname)) return;
  if (window.__gwIndexLoaded) return;
  window.__gwIndexLoaded = true;

  const LIST = document.querySelector('.top_level_genre_list');
  const ROW = LIST?.querySelector('.row');
  if (!ROW) return;

  /* ------------------------------------------------------------------ *
   * Data
   *
   * Each group is one top-level genre and every genre filed anywhere
   * beneath it. The last four are the parentless genres.
   * ------------------------------------------------------------------ */

  const GENRE_GROUPS = [
    {
      id: "action",
      label: "Action",
      terms: [
        "Action", "Action-adventure", "Metroidvania", "Soulsvania", "Survival horror",
        "Action horror", "Action roguelike", "Bullet heaven", "Roguevania", "Action RPG",
        "Diablolike", "Hunting action", "Looter shooter", "Soulslike", "Air hockey",
        "Ball and paddle", "Block breaking", "Battle royale", "Party royale", "Beat 'em up",
        "Belt scroller", "Hack and slash", "Crowd-combat", "Stylish action",
        "Dodging & catching", "Extraction", "Extraction horror", "Fighting", "2D fighting",
        "Anime fighter", "Platform fighting", "3D fighting", "Arena fighting",
        "Combat sports", "Boxing", "Fencing", "Karate", "Kickboxing", "Mixed martial arts",
        "Pro wrestling", "Sumo", "Tag fighting", "Foddian", "Fumblecore", "Immersive sim",
        ".io arena", "Launch", "Lunar lander", "Maze chase", "MOBA", "Obstacle course",
        "Pinball", "Platformer", "2D platformer", "Side-scrolling driving",
        "Single-screen platformer", "Comical action game", "3D platformer", "Movement game",
        "Auto runner", "2D auto runner", "Endless runner", "Cinematic platformer",
        "Collect-a-thon platformer", "Isometric platformer", "Precision platformer",
        "Masocore platformer", "Puzzle platformer", "Rhythm platformer",
        "Rolling platformer", "Vertical platformer", "Rocks and diamonds", "Shooter",
        "Arena shooter", "First-person shooter", "MMOFPS", "Retro FPS", "Hero shooter",
        "Horde shooter", "Movement shooter", "Paintball", "Rail shooter", "Shoot 'em up",
        "Bullet hell", "Cabal shooter", "Fixed shooter", "Tube shooter",
        "Multidirectional shooter", "Twin-stick shooter", "Run and gun",
        "Scrolling shooter", "Trance shooter", "Shooting gallery", "Light gun shooter",
        "Tactical shooter", "Milsim", "Third-person shooter", "MMOTPS", "Snake",
        "Vehicular combat", "Car combat", "Flight combat", "Mecha combat", "Naval combat",
        "Tank combat", "Whac-a-mole"
      ]
    },
    {
      id: "adventure",
      label: "Adventure",
      terms: [
        "Adventure", "Escape room", "Graphic adventure", "ADV", "Narrative adventure",
        "Narrative exploration", "Flatgame", "Parser adventure",
        "Point-and-click adventure", "Interactive fiction", "Choose your own adventure",
        "Interactive movie", "Text adventure", "One-room", "One-move", "Visual novel",
        "Kinetic novel", "Sound novel"
      ]
    },
    {
      id: "arcade",
      label: "Arcade",
      terms: [
        "Arcade", "Air hockey", "Block breaking", "Bubble shooter", "Dodging & catching",
        "Endless runner", "Fixed shooter", "Tube shooter", "Foosball", "Light gun shooter",
        "Match-three", "Maze chase", "Merge", "Suika game", "Microgame compilation",
        "Pinball", "Rocks and diamonds", "Snake", "Whac-a-mole"
      ]
    },
    {
      id: "card-game",
      label: "Card game",
      terms: [
        "Card game", "Card battle", "Card RPG", "Deckbuilder", "Roguelike deckbuilder",
        "Traditional card game", "Blackjack", "Card solitaire", "Freecell", "Klondike",
        "Pyramid solitaire", "Spider solitaire", "Crazy eights", "Gin rummy", "Go fish",
        "Hanafuda", "Poker"
      ]
    },
    {
      id: "casual",
      label: "Casual",
      terms: [
        "Casual", "Aim and shoot puzzle", "Card solitaire", "Freecell", "Klondike",
        "Pyramid solitaire", "Spider solitaire", "Cozy", "Dress up", "Edutainment",
        "Brain game", "Memory", "Language learning", "Math", "Scholastic", "Typing",
        "Fitness", "Game show", "Hidden object", "Spot the difference", "Hypercasual",
        "Endless runner", ".io arena", "Idle construction", "Mahjong solitaire",
        "Match-two", "Merge", "Suika game", "Minesweeper", "Paint by number", "Party",
        "Charades", "Party royale", "Social deduction", "Roulette", "Social MMO",
        "Social network game", "Chat interactive", "Fantasy manager", "Sort puzzle",
        "Trivia", "Virtual pet"
      ]
    },
    {
      id: "driving",
      label: "Driving",
      terms: [
        "Driving", "Car combat", "Kart racing", "Mission-based driving", "Monster truck",
        "Motorcycle", "Off-road", "Rallying", "Side-scrolling driving", "Simcade racing",
        "Sim racing", "Truck simulation"
      ]
    },
    {
      id: "horror",
      label: "Horror",
      terms: [
        "Horror", "Action horror", "Asymmetrical horror", "Creepypasta",
        "Extraction horror", "Ghost hunting", "J-horror", "Lovecraftian horror",
        "Mascot horror", "Psychological horror", "Reverse horror", "Stealth horror",
        "Survival horror"
      ]
    },
    {
      id: "mmo",
      label: "MMO",
      terms: [
        "MMO", ".io arena", "MMOFPS", "MMORPG", "MMORTS", "MMOTPS", "Social MMO"
      ]
    },
    {
      id: "puzzle",
      label: "Puzzle",
      terms: [
        "Puzzle", "Action puzzle", "Bubble shooter", "Falling block puzzle", "Grid capture",
        "Puzzle platformer", "Rocks and diamonds", "Crossword", "First-person puzzler",
        "Hidden object", "Spot the difference", "Logic puzzle", "Brain game", "Memory",
        "Cryptography", "Escape room", "Factory puzzle", "Grid puzzle", "Magic tower",
        "Minesweeper", "Pen-and-paper logic puzzle", "Nonogram", "Sudoku", "Sliding puzzle",
        "Sokoban", "Math", "Programming", "Sort puzzle", "Metroidbrainia", "Physics puzzle",
        "Aim and shoot puzzle", "Bridge building", "Rube Goldberg puzzle", "Suika game",
        "Tile-matching", "Mahjong solitaire", "Match-three", "Match-two", "Merge",
        "Tiling puzzle", "Jigsaw puzzle", "Word search"
      ]
    },
    {
      id: "racing",
      label: "Racing",
      terms: [
        "Racing", "Arcade racing", "Futuristic racing", "Kart racing", "Trick-racing",
        "Bobsledding", "Horse racing", "Rallying", "Simcade racing", "Sim racing",
        "Top-down racing"
      ]
    },
    {
      id: "rhythm",
      label: "Rhythm",
      terms: [
        "Rhythm", "Dance", "Rhythm platformer", "Singing"
      ]
    },
    {
      id: "roguelike",
      label: "Roguelike",
      terms: [
        "Roguelike", "Mystery dungeon", "Roguelite", "Action roguelike", "Bullet heaven",
        "Roguevania", "Broughlike", "Roguelike deckbuilder", "Traditional roguelike"
      ]
    },
    {
      id: "rpg",
      label: "RPG",
      terms: [
        "RPG", "Action RPG", "Diablolike", "Hunting action", "Looter shooter", "Soulslike",
        "Blobber", "Card RPG", "Gacha RPG", "JRPG", "Mystery dungeon", "Magic tower",
        "MMORPG", "MUD", "Tactical RPG", "Turn-based RPG", "Traditional roguelike",
        "Western RPG", "Isometric CRPG"
      ]
    },
    {
      id: "sandbox",
      label: "Sandbox",
      terms: [
        "Sandbox", "Ecosystem simulation", "Interior decoration", "Physics sandbox",
        "Bridge building", "Powder game", "Rube Goldberg puzzle"
      ]
    },
    {
      id: "simulation",
      label: "Simulation",
      terms: [
        "Simulation", "Cooking simulation", "God game", "Hacking simulation",
        "Job simulation", "Truck simulation", "Life simulation", "Breeding sim",
        "Ecosystem simulation", "Farm life sim", "Raising sim", "Social simulation",
        "Dating sim", "Virtual pet", "Management", "Business simulation",
        "Restaurant management", "Construction and management simulation", "City-building",
        "Survival city-building", "Colony sim", "Dungeon management", "Factory simulation",
        "Farming simulator", "Idle construction", "Transport simulation", "Fantasy manager",
        "Government simulation", "Sports management", "Association football management",
        "Pro wrestling booking simulator", "Medical simulation", "Milsim",
        "Operating system simulation", "Photography", "Physics sandbox", "Bridge building",
        "Powder game", "Rube Goldberg puzzle", "Space trading and combat", "Surveillance",
        "Ghost hunting", "Text sim", "Vehicle building", "Vehicle simulation",
        "Flight simulation", "Combat flight simulation", "Space combat simulation",
        "Space flight simulation", "Lunar lander", "Mech simulation", "Naval simulation",
        "Naval combat simulation", "Ship simulation", "Submarine simulation", "Sim racing",
        "Tank simulation", "Train simulation"
      ]
    },
    {
      id: "sports",
      label: "Sports",
      terms: [
        "Sports", "Air hockey", "American football", "Arm wrestling",
        "Association football", "Australian football", "Baseball", "Basketball",
        "Boardsport", "Hoverboarding", "Skateboarding", "Snowboarding", "Surfing",
        "Wakeboarding", "Bowling", "Combat sports", "Boxing", "Fencing", "Karate",
        "Kickboxing", "Mixed martial arts", "Pro wrestling", "Sumo", "Cricket",
        "Cue sports", "Carom billiards", "Pool", "Snooker", "Cycling", "BMX",
        "Mountain biking", "Darts", "Disc golf", "Dodgeball", "Extreme sports",
        "Bobsledding", "Paintball", "Rock climbing", "Skiing", "Ski jumping",
        "Fictional sports", "Foosball", "Golf", "Mini golf", "Handball", "Hockey",
        "Horse racing", "Hunting", "Multi-sport event", "Racket sports", "Squash",
        "Table tennis", "Tennis", "Rallying", "Rugby", "Sim racing", "Skating",
        "Target archery", "Track and field", "Volleyball", "Water sports", "Fishing",
        "Winter sports"
      ]
    },
    {
      id: "stealth",
      label: "Stealth",
      terms: [
        "Stealth", "Hide-and-seek", "Asymmetrical horror", "Prop hunt", "Stealth horror",
        "Stealth tactics"
      ]
    },
    {
      id: "strategy",
      label: "Strategy",
      terms: [
        "Strategy", "4X", "Artillery", "Auto chess", "Deckbuilder", "Roguelike deckbuilder",
        "Dungeon management", "Fairy chess", "Grand strategy", "MOBA", "Real-time strategy",
        "MMORTS", "Real-time tactics", "Stealth tactics", "Tactical RPG", "Tower defense",
        "Tug-of-war strategy", "Turn-based strategy", "Abstract strategy", "Checkers",
        "Chess", "Chinese checkers", "Go", "Gomoku", "Reversi", "Shogi", "Tic-tac-toe",
        "Xiangqi", "Card battle", "Turn-based tactics", "Wargame"
      ]
    },
    {
      id: "survival",
      label: "Survival",
      terms: [
        "Survival", "Open world survival craft", "Survival city-building"
      ]
    },
    {
      id: "traditional-game",
      label: "Traditional game",
      terms: [
        "Traditional game", "Air hockey", "Casino", "Claw game", "Game show",
        "Guessing game", "Charades", "Hangman", "Pachinko", "Pen-and-paper logic puzzle",
        "Nonogram", "Sudoku", "Pinball", "Rock paper scissors", "Roulette",
        "Sliding puzzle", "Slot machine", "Tabletop", "Abstract strategy", "Checkers",
        "Chess", "Chinese checkers", "Go", "Gomoku", "Reversi", "Shogi", "Tic-tac-toe",
        "Xiangqi", "Board game", "Backgammon", "German-style board game", "Dice game",
        "Mahjong", "Mahjong solitaire", "Traditional card game", "Blackjack",
        "Card solitaire", "Freecell", "Klondike", "Pyramid solitaire", "Spider solitaire",
        "Crazy eights", "Gin rummy", "Go fish", "Hanafuda", "Poker", "Tiling puzzle",
        "Jigsaw puzzle", "Trivia", "Whac-a-mole", "Word game", "Crossword", "Word search"
      ]
    },
    {
      id: "dungeon-crawler",
      label: "Dungeon crawler",
      terms: [
        "Dungeon crawler", "Blobber", "Magic tower", "Mystery dungeon"
      ]
    },
    {
      id: "maze",
      label: "Maze",
      terms: [
        "Maze", "Grid capture", "Maze chase", "Rocks and diamonds"
      ]
    },
    {
      id: "upgrade",
      label: "Upgrade",
      terms: [
        "Upgrade", "Incremental game", "Idle construction"
      ]
    },
    {
      id: "user-generated-content",
      label: "User generated content",
      terms: [
        "User generated content", "Drawing", "Paint by number", "Music sequencing"
      ]
    }
  ];

  const DESCRIPTOR_CATEGORIES = [
    {
      id: "art",
      label: "Art style and graphics",
      terms: [
        "Art style and graphics", "Anime art", "SD art", "ASCII art", "Cel shading",
        "Digitized sprites", "FMV", "Hand-drawn art", "Low poly", "Voxel art",
        "Minimalist art", "Monochrome art", "Pixel art", "1-bit pixel art", "HD-2D",
        "Realistic graphics", "Stylized graphics", "Vector graphics"
      ]
    },
    {
      id: "controls",
      label: "Controls and interface",
      terms: [
        "Controls and interface", "Motion control", "Non-standard controller",
        "Racing wheel", "Rhythm game controller", "Dance pad", "Guitar controller",
        "Six degrees of freedom", "Tank controls", "Touch controls", "Trackball",
        "Voice controls"
      ]
    },
    {
      id: "mechanics",
      label: "Game mechanics",
      terms: [
        "Game mechanics", "Aim down sights", "Base building", "Boss fight", "Boss rush",
        "Bullet time", "Character customization", "Cheat codes", "Collectibles",
        "Completion meter", "Cover system", "Crafting", "Daily minigame", "Day/night cycle",
        "Destruction", "Detection indicator", "Dialogue tree", "Dialogue wheel",
        "Dynamic difficulty", "Encumbrance", "Energy system", "Fast travel", "Fog of war",
        "Gacha", "Grading system", "Grid-based inventory", "Hex grid", "High score",
        "Horseback riding", "Hub world", "Item durability", "Item shop", "Item wheel",
        "Lock on", "Loot boxes", "Minigames", "Monster-collecting", "Multiple endings",
        "Navigational map", "Minimap", "Parkour", "Parry", "Party-based", "Permadeath",
        "Procedural generation", "Proximity chat", "Quest log", "Quick time event",
        "Random encounters", "Regenerating health", "Reputation system", "Research tree",
        "Selectable difficulty", "Skill-based matchmaking", "Skill tree", "Stamina",
        "Swinging", "Time limit", "Wanted meter", "Wraparound"
      ]
    },
    {
      id: "modes",
      label: "Game modes",
      terms: [
        "Game modes", "Horde mode", "In-game level editor", "Ironman mode", "New game plus",
        "Photo mode", "Time trial"
      ]
    },
    {
      id: "perspective",
      label: "Perspective and camera",
      terms: [
        "Perspective and camera", "First-person", "Fixed camera", "Fixed screen",
        "Flip screen", "Isometric", "Scrolling", "Side scroller", "Vertical scroller",
        "Side view", "Third-person", "Over-the-shoulder", "Top-down", "3/4 view"
      ]
    },
    {
      id: "themes",
      label: "Themes",
      terms: [
        "Themes", "Adult", "Advergame", "Alternate history", "Amusement parks", "Animals",
        "Anthro", "Furry", "Apes", "Birds", "Bug", "Cats", "Dinosaur", "Dogs", "Horses",
        "Rodents", "Aquatic", "Assassination", "Brutalism", "Candy", "Character", "Alien",
        "Cowboy", "Demon", "Dragon", "Dwarf", "Elf", "Giant monster", "Goblin",
        "Kemonomimi", "Knight", "Mahō shōjo", "Ninja", "Orc", "Pirate", "Robot", "Mecha",
        "Samurai", "Slimes", "Superhero", "Undead", "Ghost", "Vampire", "Zombie", "Viking",
        "Werewolf", "Witch", "Comedy", "Absurdist comedy", "Black comedy", "Parody",
        "Crime", "Crime investigation", "Cute 'em up", "Death game", "Denpa", "Dystopian",
        "Epidemic", "Espionage", "Fantasy", "Dark fantasy", "High fantasy", "Low fantasy",
        "Medieval fantasy", "Myth and folklore", "Arabian mythology", "Arthurian legend",
        "Biblical", "Celtic mythology", "Chinese mythology", "Egyptian mythology",
        "Fairy tale", "Greek mythology", "Hindu mythology", "Japanese mythology",
        "Mesoamerican mythologies", "Native American mythologies", "Norse mythology",
        "Slavic mythology", "Filmmaking", "Firefighting", "Globetrotting", "Gothic",
        "Holiday", "Christmas", "Halloween", "LGBTQ", "Gay", "Lesbian", "Transgender",
        "Liminal space", "Martial arts", "Music", "Hip hop", "Idol", "Mystery", "Detective",
        "Noir", "Occult", "Police", "Post-apocalyptic", "Postmodernism", "Religious",
        "Romance", "Bishōjo", "Otome", "Satire", "Science fiction", "Cyberpunk",
        "Space opera", "Steampunk", "Slice of life", "Space", "Surrealism", "Time period",
        "Historical", "Age of Enlightenment", "Ancient history", "Classical antiquity",
        "Cold War", "Vietnam War", "Edo period", "Feudal Japan", "Imperial China",
        "Three Kingdoms period", "Long nineteenth century", "Victorian era", "Western",
        "Medieval period", "Renaissance", "World War I", "World War II", "Prehistorical",
        "Time travel", "Time loop", "Tragedy", "Utsuge", "Underworld", "Visual arts", "War",
        "Xenofiction"
      ]
    },
    {
      id: "timekeeping",
      label: "Timekeeping",
      terms: [
        "Timekeeping", "Real-time", "Real-time with pause", "Real-time clock", "Turn-based",
        "Active time battle"
      ]
    },
    {
      id: "other",
      label: "Other",
      terms: [
        "Discrete logic", "Doujin soft", "Extended reality", "Augmented reality",
        "Location-based", "Mixed reality", "Virtual reality", "Fangame", "Gore",
        "Licensed game", "Movie tie-in", "Open world", "Toys-to-life", "Voice acting"
      ]
    }
  ];

  /* ------------------------------------------------------------------ *
   * Helpers
   * ------------------------------------------------------------------ */

  const clean = v => String(v ?? '').replace(/ /g, ' ').replace(/\s+/g, ' ').trim();

  const fold = s => clean(s).toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');

  const delay = ms => new Promise(r => setTimeout(r, ms));

  function normalizeTerm(value) {
    return String(value || '')
      .normalize('NFKD')
      .replace(/[̀-ͯ]/g, '')
      .toLowerCase()
      .replace(/&/g, ' and ')
      .replace(/['’]/g, '')
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '');
  }

  const slugFor = term => SLUG_OVERRIDES[clean(term).toLowerCase()] || normalizeTerm(term);
  const genreUrl = slug => `/games/genre/${slug}/`;

  function el(tag, props, children) {
    const node = document.createElement(tag);
    if (props) {
      for (const [k, v] of Object.entries(props)) {
        if (v == null) continue;
        if (k === 'class') node.className = v;
        else if (k === 'text') node.textContent = v;
        else if (k === 'dataset') Object.assign(node.dataset, v);
        else if (k.startsWith('on') && typeof v === 'function') node.addEventListener(k.slice(2), v);
        else node.setAttribute(k, v);
      }
    }
    for (const c of [].concat(children || [])) {
      if (c == null || c === false) continue;
      node.appendChild(typeof c === 'string' ? document.createTextNode(c) : c);
    }
    return node;
  }

  function debounce(fn, ms) {
    let t;
    return (...a) => {
      clearTimeout(t);
      t = setTimeout(() => fn(...a), ms);
    };
  }

  function readJson(key) {
    try {
      return JSON.parse(localStorage.getItem(key) || '{}') || {};
    } catch {
      return {};
    }
  }

  function writeJson(key, obj) {
    try {
      localStorage.setItem(key, JSON.stringify(obj));
    } catch {
      /* storage blocked - fine, it just won't be remembered */
    }
  }

  /* ------------------------------------------------------------------ *
   * Index of every genre and descriptor
   * ------------------------------------------------------------------ */

  // slug -> { label, slug, kind: 'genre' | 'descriptor', top, parents: Set }
  const INDEX = new Map();

  function entryFor(term, kind) {
    const slug = slugFor(term);
    let entry = INDEX.get(slug);
    if (!entry) {
      entry = { label: term, slug, kind, top: false, parents: new Set(), key: fold(term) };
      INDEX.set(slug, entry);
    }
    return entry;
  }

  for (const group of GENRE_GROUPS) {
    for (const term of group.terms) {
      const entry = entryFor(term, 'genre');
      if (term === group.label) entry.top = true;
      else entry.parents.add(group.label);
    }
  }

  for (const cat of DESCRIPTOR_CATEGORIES) {
    // "Other" is a bucket of ours, not a category on the site.
    const real = cat.terms.includes(cat.label);
    if (real) entryFor(cat.label, 'descriptor').parents.add('Descriptors');
    for (const term of cat.terms) {
      if (term === cat.label) continue;
      entryFor(term, 'descriptor').parents.add(real ? cat.label : 'Descriptors');
    }
  }

  // Top-level slug -> its family, as a tree of { label, slug, children }.
  // Genre families are one level deep (the lists don't record nesting);
  // descriptors nest one level under their category.
  const FAMILIES = new Map();
  const node = (label, slug, children = []) => ({ label, slug, children });

  for (const group of GENRE_GROUPS) {
    FAMILIES.set(group.id, {
      noun: 'subgenre',
      tree: group.terms.filter(t => t !== group.label).map(t => node(t, slugFor(t)))
    });
  }
  FAMILIES.set('descriptors', {
    noun: 'descriptor',
    tree: DESCRIPTOR_CATEGORIES.map(cat => node(
      cat.label,
      cat.terms.includes(cat.label) ? slugFor(cat.label) : null,
      cat.terms.filter(t => t !== cat.label).map(t => node(t, slugFor(t)))
    ))
  });

  // Distinct genres in a tree - the site repeats some (Metroidvania sits under
  // both Action-adventure and 2D platformer).
  function countTree(tree, seen = new Set()) {
    for (const n of tree) {
      if (n.slug) seen.add(n.slug);
      countTree(n.children || [], seen);
    }
    return seen.size;
  }

  function familySize(slug) {
    const fam = FAMILIES.get(slug);
    return fam ? countTree(fam.tree) : 0;
  }

  /* ------------------------------------------------------------------ *
   * Read the site's cards
   * ------------------------------------------------------------------ */

  const settings = Object.assign({ sort: 'az' }, readJson(STORE_KEY));
  const saveSettings = () => writeJson(STORE_KEY, settings);

  const cards = [];

  function slugFromBlock(block) {
    const link = block.querySelector('a.genre_name[href]')?.getAttribute('href') || '';
    const m = (block.getAttribute('onclick') || link).match(/\/games\/genre\/([^/'"]+)\//);
    return m ? m[1] : null;
  }

  function collectSiteCards() {
    ROW.querySelectorAll('.genre_block.top_level_block').forEach((block, i) => {
      const slug = slugFromBlock(block);
      if (!slug) return;
      const desc = block.querySelector('.genre_description');
      cards.push({
        slug,
        label: clean(block.querySelector('.genre_name')?.textContent) || slug,
        descNodes: desc ? [...desc.childNodes].map(n => n.cloneNode(true)) : [],
        siteIndex: i,
        directCount: Number((block.querySelector('.genre_subgenres')?.textContent.match(/\d+/) || [0])[0]),
        added: false
      });
    });
  }

  function addParentlessCards() {
    // If the site's own cards couldn't be read (markup changed), adding every
    // "missing" group would duplicate the whole page - so don't.
    if (cards.length < 10) return;
    const present = new Set(cards.map(c => c.slug));
    for (const group of GENRE_GROUPS) {
      if (present.has(group.id)) continue;
      cards.push({
        slug: group.id,
        label: group.label,
        descNodes: null,
        siteIndex: Infinity,
        directCount: 0,
        added: true
      });
    }
  }

  /* ------------------------------------------------------------------ *
   * Rows: a big card per top-level genre, its family underneath
   * ------------------------------------------------------------------ */

  function renderTree(tree) {
    const ul = el('ul', { class: 'gwi-tree' });
    for (const n of tree) {
      const name = n.slug
        ? el('a', { class: 'gwi-item-name', href: genreUrl(n.slug), text: n.label })
        : el('span', { class: 'gwi-item-name', text: n.label });
      const li = el('li', { class: 'gwi-item', dataset: { key: fold(n.label) } }, [name]);
      if (n.children.length) li.appendChild(renderTree(n.children));
      ul.appendChild(li);
    }
    return ul;
  }

  function buildRow(card) {
    const url = genreUrl(card.slug);
    const fam = FAMILIES.get(card.slug);
    const size = familySize(card.slug);

    card.desc = el('div', { class: 'gwi-desc' });
    if (card.descNodes) card.descNodes.forEach(n => card.desc.appendChild(n));
    else card.desc.append(el('span', { class: 'gwi-pending', text: 'Loading description…' }));

    const body = el('div', { class: 'gwi-body' }, [
      el('h2', { class: 'gwi-name' }, [el('a', { href: url, text: card.label })]),
      card.added ? el('div', { class: 'gwi-badge', text: 'No parent genre - not listed by the site' }) : null,
      card.desc
    ]);

    card.row = el('section', { class: 'gwi-row-entry', dataset: { slug: card.slug } }, [
      el('div', { class: 'gwi-card' }, [body])
    ]);

    if (!fam || !size) return;

    card.size = size;
    const toggle = el('button', { type: 'button', class: 'gwi-show' });
    body.appendChild(toggle);

    card.tree = renderTree(fam.tree);
    card.sub = el('div', { class: 'gwi-sub' }, [card.tree]);
    card.row.appendChild(card.sub);
    card.items = [...card.tree.querySelectorAll('.gwi-item')];

    card.setLabel = () => {
      const n = card.size;
      toggle.textContent = `${card.open ? 'Hide' : 'Show'} ${n} ${n === 1 ? fam.noun : fam.noun + 's'}`;
    };

    card.setOpen = open => {
      card.open = open;
      card.row.classList.toggle('gwi-open', open);
      card.setLabel();
      toggle.setAttribute('aria-expanded', String(open));
      // Open: the description drops below the compact card, as on RYM.
      if (open) card.sub.insertBefore(card.desc, card.sub.firstChild);
      else body.insertBefore(card.desc, toggle);
      if (open) loadTree(card);
    };
    toggle.addEventListener('click', () => {
      card.userOpen = !card.open;
      card.setOpen(card.userOpen);
    });
    card.userOpen = false;
    card.setOpen(false);
  }

  /* ------------------------------------------------------------------ *
   * Genre pages: nested subgenre tree + description
   *
   * A genre page lists its whole family as nested
   *   .page_object_section_subgenres > ul.subgenre_list
   *     > li > div.subgenre_list_item > a   (+ ul.subgenre_list for children)
   * and its write-up in .page_section_biography_body.
   * ------------------------------------------------------------------ */

  function parseTree(doc) {
    const root = doc.querySelector('.page_object_section_subgenres > ul.subgenre_list');
    const walk = ul => [...ul.children]
      .filter(li => li.tagName === 'LI')
      .map(li => {
        const a = li.querySelector(':scope > .subgenre_list_item > a[href]');
        if (!a) return null;
        const m = a.getAttribute('href').match(/\/games\/genre\/([^/]+)\//);
        const sub = li.querySelector(':scope > ul.subgenre_list');
        return {
          label: clean(a.textContent),
          slug: m ? decodeURIComponent(m[1]) : slugFor(a.textContent),
          children: sub ? walk(sub) : []
        };
      })
      .filter(Boolean);
    return root ? walk(root) : [];
  }

  // First paragraph of the write-up; the meta tag is only "X video games genre."
  function extractDescription(doc) {
    const bio = doc.querySelector('.page_section_biography_body');
    if (bio) {
      const first = bio.innerHTML.split(/<br\s*\/?>\s*<br\s*\/?>/i)[0];
      const text = clean(new DOMParser().parseFromString(first, 'text/html').body.textContent);
      if (text.length > 20) return text;
    }
    return '';
  }

  const pageCache = readJson(PAGE_CACHE_KEY);
  const inflight = {};
  let queue = Promise.resolve();
  let lastFetch = 0;

  // One request at a time, spaced out, so "Expand all" doesn't hammer the site.
  function getPage(slug) {
    const hit = pageCache[slug];
    if (hit && Date.now() - hit.t < PAGE_CACHE_TTL_MS) return Promise.resolve(hit);
    if (!FETCH_PAGES) return Promise.resolve(null);
    if (inflight[slug]) return inflight[slug];

    const job = queue.then(async () => {
      const wait = lastFetch + REQUEST_DELAY_MS - Date.now();
      if (wait > 0) await delay(wait);
      lastFetch = Date.now();
      try {
        const res = await fetch(genreUrl(slug), { credentials: 'include' });
        if (!res.ok) throw new Error(`${res.status}`);
        const doc = new DOMParser().parseFromString(await res.text(), 'text/html');
        const entry = { t: Date.now(), d: extractDescription(doc), tree: parseTree(doc) };
        pageCache[slug] = entry;
        writeJson(PAGE_CACHE_KEY, pageCache);
        return entry;
      } catch (err) {
        console.warn('[gw-index] fetch failed for', slug, err);
        return null;
      } finally {
        delete inflight[slug];
      }
    });
    queue = job.then(() => {});
    inflight[slug] = job;
    return job;
  }

  // Swap the flat fallback list for the site's real nested tree.
  function loadTree(card) {
    if (card.treeState) return;
    card.treeState = 'loading';
    card.sub.classList.add('gwi-loading');
    getPage(card.slug).then(page => {
      card.sub.classList.remove('gwi-loading');
      if (page?.tree?.length) {
        const tree = renderTree(page.tree);
        card.tree.replaceWith(tree);
        card.tree = tree;
        card.items = [...tree.querySelectorAll('.gwi-item')];
        card.size = countTree(page.tree);
        card.setLabel();
        if (query) applySearch();
        card.treeState = 'done';
      } else {
        card.treeState = page ? 'done' : null; // retry next open after a failure
      }
    });
  }

  function loadDescriptions() {
    const fallback = 'Glitchwave files this genre under no parent, so the site never lists it on this page.';
    for (const card of cards.filter(c => c.added)) {
      getPage(card.slug).then(page => {
        card.desc.textContent = page?.d || fallback;
      });
    }
  }

  /* ------------------------------------------------------------------ *
   * Sort, view options, search
   * ------------------------------------------------------------------ */

  const SORTS = {
    az: (a, b) => a.label.localeCompare(b.label, undefined, { sensitivity: 'base' }),
    family: (a, b) => familySize(b.slug) - familySize(a.slug) || SORTS.az(a, b),
    direct: (a, b) => b.directCount - a.directCount || SORTS.az(a, b)
  };

  const ui = {};
  let query = '';

  function applySort() {
    const cmp = SORTS[settings.sort] || SORTS.az;
    // Genres down the left, descriptors on the right.
    for (const c of [...cards].sort(cmp)) {
      (c.slug === 'descriptors' ? ui.descCol : ui.genreCol).appendChild(c.row);
    }
  }

  function search(q) {
    const terms = fold(q).split(/\s+/).filter(Boolean);
    if (!terms.length) return [];
    const first = terms[0];
    return [...INDEX.values()]
      .filter(e => terms.every(t => e.key.includes(t)))
      .sort((a, b) =>
        (b.key === first) - (a.key === first) ||
        b.key.startsWith(first) - a.key.startsWith(first) ||
        (a.kind === 'genre' ? 0 : 1) - (b.kind === 'genre' ? 0 : 1) ||
        a.label.localeCompare(b.label)
      );
  }

  function renderResults(results) {
    ui.results.textContent = '';
    if (!query) {
      ui.results.hidden = true;
      return;
    }
    ui.results.hidden = false;

    if (!results.length) {
      ui.results.appendChild(el('div', { class: 'gwi-none', text: 'No genre or descriptor matches.' }));
      return;
    }

    for (const r of results.slice(0, MAX_RESULTS)) {
      const where = r.top
        ? (r.parents.size ? `top level · also in ${[...r.parents].join(', ')}` : 'top level')
        : r.parents.size
          ? `in ${[...r.parents].join(', ')}`
          : (r.kind === 'genre' ? 'no parent genre' : '');
      ui.results.appendChild(el('a', { class: 'gwi-result', href: genreUrl(r.slug) }, [
        el('span', { class: 'gwi-result-name', text: r.label }),
        r.kind === 'descriptor' ? el('span', { class: 'gwi-tag', text: 'descriptor' }) : null,
        where ? el('span', { class: 'gwi-result-where', text: where }) : null
      ]));
    }
    if (results.length > MAX_RESULTS) {
      ui.results.appendChild(el('div', {
        class: 'gwi-none',
        text: `…and ${results.length - MAX_RESULTS} more. Keep typing to narrow it down.`
      }));
    }
  }

  function applySearch() {
    const results = search(query);
    renderResults(results);
    ui.results.firstElementChild?.classList.add('gwi-result-first');

    const terms = fold(query).split(/\s+/).filter(Boolean);
    let shown = 0;

    for (const card of cards) {
      if (!terms.length) {
        card.row.hidden = false;
        card.items?.forEach(i => i.classList.remove('gwi-hit'));
        card.setOpen?.(card.userOpen);
        shown++;
        continue;
      }
      const selfHit = terms.every(t => fold(card.label).includes(t));
      let itemHit = false;
      card.items?.forEach(i => {
        const h = terms.every(t => i.dataset.key.includes(t));
        i.classList.toggle('gwi-hit', h);
        if (h) itemHit = true;
      });
      card.row.hidden = !selfHit && !itemHit;
      if (!card.row.hidden) shown++;
      card.setOpen?.(itemHit || card.userOpen);
    }

    ui.status.textContent = terms.length
      ? `${results.length} match${results.length === 1 ? '' : 'es'} · ${shown} famil${shown === 1 ? 'y' : 'ies'}`
      : `${cards.length} top-level genres · ${INDEX.size} genres and descriptors`;
  }

  function buildToolbar() {
    ui.search = el('input', {
      type: 'search',
      id: 'gwi-search',
      placeholder: 'Find any genre or descriptor…   (press / to focus)',
      autocomplete: 'off',
      oninput: debounce(e => {
        query = e.target.value;
        applySearch();
      }, 120)
    });
    ui.search.addEventListener('keydown', e => {
      if (e.key === 'Enter') {
        const first = ui.results.querySelector('a.gwi-result');
        if (!first) return;
        if (e.ctrlKey || e.metaKey) window.open(first.href, '_blank');
        else location.assign(first.href);
      } else if (e.key === 'Escape') {
        ui.search.value = '';
        query = '';
        applySearch();
        ui.search.blur();
      }
    });

    const sortSelect = el('select', {
      onchange: e => {
        settings.sort = e.target.value;
        saveSettings();
        applySort();
      }
    }, [
      el('option', { value: 'az', text: 'A–Z' }),
      el('option', { value: 'family', text: 'Largest family first' }),
      el('option', { value: 'direct', text: 'Most direct subgenres' })
    ]);
    sortSelect.value = settings.sort in SORTS ? settings.sort : 'az';

    const expandBtn = el('button', { type: 'button', class: 'gwi-btn', text: 'Expand all' });
    expandBtn.addEventListener('click', () => {
      const open = !cards.some(c => c.setOpen && c.userOpen);
      cards.forEach(c => {
        if (!c.setOpen) return;
        c.userOpen = open;
        c.setOpen(open);
      });
      expandBtn.textContent = open ? 'Collapse all' : 'Expand all';
    });

    ui.status = el('span', { id: 'gwi-status' });
    ui.results = el('div', { id: 'gwi-results', hidden: '' });

    const bar = el('div', { id: 'gwi-bar' }, [
      el('div', { class: 'gwi-row' }, [ui.search]),
      el('div', { class: 'gwi-row' }, [
        el('span', { class: 'gwi-label', text: 'Sort' }), sortSelect,
        expandBtn,
        ui.status
      ]),
      ui.results
    ]);

    ui.genreCol = el('div', { class: 'gwi-col gwi-col-genres' });
    ui.descCol = el('div', { class: 'gwi-col gwi-col-descriptors' });
    ui.list = el('div', { id: 'gwi-list' }, [ui.genreCol, ui.descCol]);
    LIST.parentNode.insertBefore(bar, LIST);
    LIST.parentNode.insertBefore(ui.list, LIST);
    LIST.classList.add('gwi-site-hidden');
  }

  document.addEventListener('keydown', e => {
    const t = e.target;
    const typing = t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.tagName === 'SELECT' || t.isContentEditable);
    if (typing || e.metaKey || e.ctrlKey || e.altKey) return;
    if (e.key === '/') {
      e.preventDefault();
      ui.search.focus();
      ui.search.select();
    }
  });

  /* ------------------------------------------------------------------ *
   * Styles
   * ------------------------------------------------------------------ */

  function addCss() {
    document.head.appendChild(el('style', {
      id: 'gwi-style',
      text: `
        #gwi-bar, #gwi-list {
          --gwi-fg: #222;
          --gwi-dim: #666;
          --gwi-bg: rgba(0,0,0,.035);
          --gwi-bg2: rgba(0,0,0,.06);
          --gwi-line: rgba(0,0,0,.18);
          --gwi-accent: #840505;
          --gwi-hit: rgba(132,5,5,.12);
          --gwi-card: #fff;
          --gwi-link: #34518f;
          --gwi-show: #e2e3e7;
          --gwi-show-hover: #d6d8dd;
          --gwi-rail: #5b74b8;
        }
        html.theme_night #gwi-bar, html.theme_night #gwi-list {
          --gwi-fg: #e6e6e6;
          --gwi-dim: #9a9a9a;
          --gwi-bg: rgba(255,255,255,.06);
          --gwi-bg2: rgba(255,255,255,.10);
          --gwi-line: rgba(255,255,255,.20);
          --gwi-accent: #d22c2c;
          --gwi-hit: rgba(210,44,44,.22);
          --gwi-card: #232325;
          --gwi-link: #8fa8e6;
          --gwi-show: #34353a;
          --gwi-show-hover: #3f4046;
          --gwi-rail: #6f86c6;
        }

        .gwi-site-hidden { display: none !important; }

        /* Toolbar */
        #gwi-bar {
          font: 13px/1.45 system-ui, -apple-system, "Segoe UI", Helvetica, Arial, sans-serif;
          color: var(--gwi-fg);
          background: var(--gwi-bg);
          border: 1px solid var(--gwi-line);
          border-radius: 8px;
          padding: 8px 10px;
          margin: 10px 0.9375rem 16px;
        }
        #gwi-bar * { box-sizing: border-box; }
        .gwi-row { display: flex; flex-wrap: wrap; gap: 8px; align-items: center; }
        .gwi-row + .gwi-row { margin-top: 8px; }
        .gwi-label { color: var(--gwi-dim); font-size: 11px; text-transform: uppercase; letter-spacing: .05em; }
        #gwi-bar input[type="search"], #gwi-bar select {
          font: inherit;
          color: var(--gwi-fg);
          background: var(--gwi-bg2);
          border: 1px solid var(--gwi-line);
          border-radius: 4px;
          padding: 5px 8px;
          margin: 0;
          height: auto;
          width: auto;
        }
        #gwi-search { flex: 1 1 100%; font-size: 14px !important; }
        .gwi-btn {
          font: inherit; font-weight: 600;
          color: var(--gwi-fg);
          background: var(--gwi-bg2);
          border: 1px solid var(--gwi-line);
          border-radius: 4px;
          padding: 4px 9px;
          margin: 0;
          cursor: pointer;
        }
        .gwi-btn:hover { border-color: var(--gwi-accent); }
        .gwi-check { display: inline-flex; align-items: center; gap: 5px; cursor: pointer; white-space: nowrap; margin: 0; font: inherit; color: inherit; }
        .gwi-check input { margin: 0; }
        #gwi-status { color: var(--gwi-dim); margin-left: auto; }
        #gwi-results {
          margin-top: 8px;
          max-height: 360px;
          overflow-y: auto;
          border-top: 1px solid var(--gwi-line);
          padding-top: 6px;
          columns: 2 280px;
          column-gap: 16px;
        }
        #gwi-results[hidden] { display: none; }
        .gwi-result { display: block; break-inside: avoid; padding: 3px 6px; border-radius: 4px; text-decoration: none; }
        .gwi-result:hover, .gwi-result-first { background: var(--gwi-bg2); }
        .gwi-result-name { font-weight: 600; }
        .gwi-result-where { color: var(--gwi-dim); font-size: 12px; margin-left: 6px; }
        .gwi-tag {
          font-size: 10px; text-transform: uppercase; letter-spacing: .05em;
          color: var(--gwi-dim); border: 1px solid var(--gwi-line); border-radius: 3px;
          padding: 0 4px; margin-left: 6px;
        }
        .gwi-none { color: var(--gwi-dim); padding: 3px 6px; }

        /* Rows */
        #gwi-list {
          margin: 0 0.9375rem 24px;
          color: var(--gwi-fg);
          display: grid;
          grid-template-columns: minmax(0, 3fr) minmax(0, 2fr);
          gap: 24px;
          align-items: start;
        }
        .gwi-col-descriptors .gwi-card { gap: 24px; padding-right: 24px; }
        .gwi-col-descriptors:empty { display: none; }
        @media (max-width: 900px) {
          #gwi-list { grid-template-columns: minmax(0, 1fr); }
        }
        #gwi-list * { box-sizing: border-box; }
        .gwi-row-entry { margin: 0 0 20px; }
        .gwi-row-entry[hidden] { display: none; }

        .gwi-card {
          display: flex;
          align-items: flex-start;
          gap: 40px;
          background: var(--gwi-card);
          border-radius: 16px;
          padding: 22px 36px 22px 22px;
          box-shadow: 0 1px 3px rgba(0,0,0,.06);
          transition: padding .15s;
        }
        .gwi-open .gwi-card {
          gap: 16px;
          padding: 18px 36px 18px 20px;
          box-shadow: 0 2px 8px rgba(0,0,0,.12);
        }

        .gwi-body { flex: 1 1 auto; min-width: 0; padding-top: 4px; }
        .gwi-name { font-size: 1.75em; font-weight: 700; line-height: 1.2; margin: 0 0 10px; }
        .gwi-name a { color: var(--gwi-link); text-decoration: none; }
        .gwi-name a:hover { text-decoration: underline; }
        .gwi-badge { color: var(--gwi-dim); font-style: italic; font-size: .9em; margin: -4px 0 8px; }
        .gwi-desc { font-size: 1.15em; line-height: 1.55; margin: 0 0 16px; }
        .gwi-pending { opacity: .5; font-style: italic; }

        .gwi-show {
          display: block;
          width: 100%;
          margin: 0;
          padding: 12px 16px;
          border: 0;
          border-radius: 4px;
          background: var(--gwi-show);
          color: var(--gwi-fg);
          font: inherit;
          font-size: 1.08em;
          font-weight: 700;
          cursor: pointer;
          transition: background .12s;
        }
        .gwi-show:hover { background: var(--gwi-show-hover); }

        /* Family list under an open card */
        .gwi-sub { display: none; padding: 22px 20px 4px; }
        .gwi-open .gwi-sub { display: block; }
        .gwi-sub > .gwi-desc { font-size: 1.05em; margin-bottom: 20px; }
        .gwi-loading > .gwi-tree { opacity: .45; transition: opacity .2s; }

        .gwi-tree { list-style: none; margin: 0; padding: 0; }
        .gwi-item { margin: 0 0 8px; padding: 0; line-height: 1.35; }
        .gwi-item:last-child { margin-bottom: 0; }
        .gwi-item-name { font-size: 1.1em; font-weight: 700; color: var(--gwi-link); text-decoration: none; }
        a.gwi-item-name:hover { text-decoration: underline; }
        span.gwi-item-name { color: var(--gwi-fg); }
        .gwi-item.gwi-hit > .gwi-item-name { background: var(--gwi-hit); border-radius: 3px; padding: 0 3px; margin: 0 -3px; }

        /* Nested level: indented with a rail on the left */
        .gwi-item > .gwi-tree {
          margin: 6px 0 10px;
          padding: 2px 0 2px 22px;
          border-left: 4px solid var(--gwi-rail);
        }
        .gwi-item > .gwi-tree .gwi-item-name { font-size: 1em; }
        .gwi-item > .gwi-tree > .gwi-item { margin-bottom: 6px; }

        /* Genre families are flat: run them in columns so long ones stay short */
        .gwi-sub > .gwi-tree:not(:has(.gwi-tree)) { columns: 3 220px; column-gap: 32px; }
        .gwi-sub > .gwi-tree:not(:has(.gwi-tree)) > .gwi-item { break-inside: avoid; margin-bottom: 10px; }

        @media (max-width: 640px) {
          .gwi-card { gap: 16px; padding: 16px; }

          .gwi-name { font-size: 1.4em; }
          .gwi-desc { font-size: 1em; }
          .gwi-sub { padding: 16px 8px 4px; }
          .gwi-item > .gwi-tree { padding-left: 16px; }
        }
      `
    }));
  }

  /* ------------------------------------------------------------------ *
   * Go
   * ------------------------------------------------------------------ */

  addCss();
  collectSiteCards();
  if (!cards.length) return; // markup changed: leave the site's page alone
  addParentlessCards();
  buildToolbar();
  cards.forEach(buildRow);
  applySort();
  applySearch();
  loadDescriptions();

  window.GWINDEX = { cards, INDEX, FAMILIES, settings };
})();
