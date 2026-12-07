import { Book } from "../types";
import { LIBRARY_BOOKS } from "./library";

export const SAMPLE_BOOKS: Book[] = [
  // Full-length public-domain books (text is loaded on demand, see LibraryBookLoader)
  ...LIBRARY_BOOKS,
  {
    id: "astronomy-basics",
    title: "A Simple Guide to Outer Space",
    author: "Dr. Elena Vance",
    coverColor: "from-blue-600 to-cyan-500",
    coverIcon: "Orbit",
    category: "Personal Growth / Science",
    difficulty: "Moderate",
    reading_time: 12,
    description: "An elegant, distraction-free introductory guide to the stars, explaining gravity, planetary orbits, and solar phenomena with absolute clarity.",
    ageGroup: "Teens",
    coverUrl: "https://covers.openlibrary.org/b/id/8308253-M.jpg",
    chapters: [
      {
        id: "chapter-1",
        title: "Chapter 1: The Invisible Glue of Gravity",
        content: [
          "Have you ever wondered what keeps our feet firmly planted on the ground, or why the Moon doesn't drift off into the dark depths of outer space? The answer lies in a wonderful, invisible pull called gravity.",
          "Gravity is a fundamental force of attraction between objects. Everything that has mass—which means anything made of matter—has a gravitational pull. The more mass an object has, the stronger its gravitational pull is.",
          "This is why the Earth pulls on us so tightly: because the Earth is unbelievably massive! And this same force is what keeps the planets circling around the massive Sun in neat, predictable pathways called orbits.",
          "Imagine swinging a ball on a string in a circle. The string acts just like gravity, holding the ball near you so it can't fly away. Without this gravity, planets would float straight off into deep space."
        ]
      },
      {
        id: "chapter-2",
        title: "Chapter 2: The Dance of Solar Eclipses",
        content: [
          "A solar eclipse is one of the most stunning astronomical events you can witness from Earth. It occurs when the Moon, orbiting around us, passes directly between the Sun and our planet.",
          "When the Moon is positioned perfectly, it casts a shadow parts of the Earth. If you stand inside this primary dark shadow, called the umbra, the Moon blocks out the Sun completely, turning day into temporary twilight.",
          "If you are standing in the partial, outer shadow, called the penumbra, you see a crescent Sun. This cosmic alignment is a perfect demonstration of geometry in the stellar sky."
        ]
      }
    ],
    characters: [],
    concepts: [
      {
        term: "Gravity",
        definition: "The natural force that pulls objects toward each other, particularly down toward the center of a planet.",
        keyTerms: ["Force", "Attraction", "Mass", "Orbits"],
        examples: ["An apple falling from a tree.", "The Moon circling around Earth without drifting away."]
      },
      {
        term: "Solar Eclipse",
        definition: "A celestial event where the Moon passes between the Sun and Earth, blocking sunlight either partially or fully.",
        keyTerms: ["Umbra", "Penumbra", "Alignment", "Shadow"],
        examples: ["The Sun disappearing in the middle of the day, leaving a luminous violet corona around a dark disc."]
      },
      {
        term: "Orbit",
        definition: "The regular, curved path that a satellite, planet, or celestial body takes around another body in space.",
        keyTerms: ["Pathway", "Revolution", "Gravitational Hold"],
        examples: ["Earth traveling in its 365-day loop around the Sun.", "The International Space Station traveling around Earth."]
      }
    ]
  },
  {
    id: "peter-pan",
    title: "Peter Pan",
    author: "J. M. Barrie",
    coverColor: "from-green-600 to-teal-900",
    coverIcon: "Wind",
    category: "Beginner Classics",
    difficulty: "Easy",
    reading_time: 12,
    description: "Fly away with Peter Pan, Wendy, and Tinker Bell to Neverland, where children never grow up and adventure awaits around every corner.",
    ageGroup: "Kids",
    coverUrl: "https://covers.openlibrary.org/b/id/10543232-M.jpg",
    chapters: [
      {
        id: "chapter-1",
        title: "Chapter I: Peter Breaks Through",
        content: [
          "All children, except one, grow up. They soon know that they will grow up, and the way Wendy knew was this.",
          "One day when she was two years old she was playing in a garden, and she plucked another flower and ran with it to her mother. I suppose she must have looked rather delightful, for Mrs. Darling put her hand to her heart and cried, 'Oh, why can't you remain like this forever!'",
          "This was all that passed between them on the subject, but henceforth Wendy knew that she must grow up. You always know after you are two. Two is the beginning of the end."
        ]
      }
    ],
    characters: [
      {
        name: "Peter Pan",
        role: "The Boy Who Wouldn't Grow Up",
        relationships: "Leader of the Lost Boys; friend to Wendy and Tinker Bell.",
        events: "Flew into the Darling nursery in search of his lost shadow."
      },
      {
        name: "Wendy Darling",
        role: "Nursery Companion",
        relationships: "Eldest sister of John and Michael Darling.",
        events: "Sewed Peter Pan's shadow back onto his feet."
      }
    ],
    concepts: []
  },
  {
    id: "the-little-prince",
    title: "The Little Prince",
    author: "Antoine de Saint-Exupéry",
    coverColor: "from-amber-400 to-orange-600",
    coverIcon: "Sun",
    category: "Beginner Classics",
    difficulty: "Easy",
    reading_time: 10,
    description: "An aviator stranded in the Sahara meets a small young prince from an asteroid who shares cosmic wisdom on things of true value.",
    ageGroup: "Kids",
    coverUrl: "https://covers.openlibrary.org/b/id/12711019-M.jpg",
    chapters: [
      {
        id: "chapter-1",
        title: "Chapter I: The Pilot and the Little Prince",
        content: [
          "Once when I was six years old I saw a magnificent picture in a book, called True Stories from Nature, about the primeval forest. It was a picture of a boa constrictor in the act of swallowing an animal.",
          "I showed my masterpiece to the grown-ups, and asked them whether the drawing frightened them. But they answered: 'Frighten? Why should anyone be frightened by a hat?'",
          "My drawing was not a picture of a hat. It was a picture of a boa constrictor digesting an elephant. But since the grown-ups were not able to understand it, I made another drawing: I drew the inside of the boa constrictor."
        ]
      }
    ],
    characters: [
      {
        name: "The Little Prince",
        role: "Celestial Traveler",
        relationships: "Visitor from Asteroid B-612.",
        events: "Asked the narrator to draw a sheep, displaying high curiosity."
      },
      {
        name: "The Narrator",
        role: "Stranded Aviator",
        relationships: "Friend of the Little Prince in the desert.",
        events: "Attempted to repair his airplane engine while discussing drawing and roses."
      }
    ],
    concepts: []
  }
];

// Helper to estimate reading difficulty level descriptions for visual stress readers
export const DIFFICULTY_SPECS = {
  Easy: {
    badgeColor: "bg-green-100 text-green-800 border-green-200 dark:bg-green-950/40 dark:text-green-300 dark:border-green-800/60",
    desc: "Short sentences, simple vocabulary. Ideal for quick decodings and lower cognitive load."
  },
  Moderate: {
    badgeColor: "bg-blue-100 text-blue-800 border-blue-200 dark:bg-blue-950/40 dark:text-blue-300 dark:border-blue-800/60",
    desc: "Standard sentence variety, occasional complex details. Comfortable pacing with concept anchors."
  },
  Challenging: {
    badgeColor: "bg-amber-100 text-amber-800 border-amber-200 dark:bg-amber-950/40 dark:text-amber-300 dark:border-amber-800/60",
    desc: "Longer compound sentences, deep analytical vocabulary, or metaphorical language styles."
  }
};

// Word Assistance definitions dictionary (Simulates clicked word popups without page reload)
export const WORD_DICTIONARY: Record<string, { definition: string; pronunciation: string; example: string; simple: string }> = {
  curiouser: {
    definition: "An informal, playful variation of 'more curious', representing extreme strangeness or a sense of mounting wonder.",
    pronunciation: "kyoo-ree-uh-ser",
    simple: "Extremely unusual or getting weirder.",
    example: "The strange event made Alice cry out that things were growing 'curiouser'!"
  },
  vermin: {
    definition: "Wild animals or insects that are believed to be harmful, pests, or difficult to control.",
    pronunciation: "vur-min",
    simple: "A troublesome pest or creepy-crawly bug.",
    example: "Gregor woke to find himself turned into a huge segment of vermin."
  },
  gravity: {
    definition: "The fundamental attraction force by which terrestrial bodies tend to fall toward the center of the earth.",
    pronunciation: "grav-i-tee",
    simple: "The natural pull that holds us down onto the floor.",
    example: "Gravity is what keeps the oceans from floating off into outer space."
  },
  waistcoat: {
    definition: "A sleeveless, snug garment worn over a shirt, usually having buttons down the front (often called a vest).",
    pronunciation: "wayst-koht",
    simple: "A fancy sleeveless button-up jacket.",
    example: "The frantic White Rabbit reached into his waistcoat pocket to pull out his gold watch."
  },
  eclipse: {
    definition: "An astronomical phenomenon where one celestial body moves into the shadow of another body, blocking its light.",
    pronunciation: "ih-klips",
    simple: "When the moon covers up the sun, making daytime look dark like night.",
    example: "We wore special safety glasses to watch the beautiful solar eclipse."
  },
  curiosity: {
    definition: "A strong desire to know or learn something new; an inquisitive interest about the surrounding world.",
    pronunciation: "kyoo-ree-os-i-tee",
    simple: "Being very eager to learn or discover something.",
    example: "Burning with curiosity, she rushed out to investigate where the rabbit had gone."
  },
  metamorphosis: {
    definition: "A biological or physical transformation from an immature form to an adult form, or a major change in appearance and character.",
    pronunciation: "met-uh-mawr-huf-sis",
    simple: "A complete physical change from one form into another, like a caterpillar turning into a butterfly.",
    example: "Gregor Samsa experienced a terrifying metamorphosis overnight."
  },
  fundamental: {
    definition: "Forming a necessary base, core rule, or central foundation of immense importance.",
    pronunciation: "fuhn-duh-men-tl",
    simple: "The most basic and important building block of something.",
    example: "Strong reading comprehension is a fundamental life skill."
  }
};
