export const CAMPUS_NAME = "Mahatma Gandhi University";
export const MGU_UNIVERSITY_FULL = "Mahatma Gandhi University, Kerala, India";
export const MGU_SHORT_LABEL = "MGU Kerala";
export const FACE_MATCH_THRESHOLD = 0.58;
export const FACE_MANUAL_REVIEW_MAX_RETRIES = 3;

export const BRAND = {
  name: "duora",
  tagline: "Beyond Classrooms",
  landingHeadline: "Beyond Classrooms.",
  landingSubtext:
    "Meet students beyond your department. Make friends, find project partners, and discover campus life together.",
  colors: {
    primary: "#0E4F52",
    primaryDark: "#0A3B3E",
    cream: "#EEF3E8",
    secondary: "#EEF3E8",
    subtle: "#E3EBDC",
    action: "#E07B0F",
    actionHover: "#C96C0B",
    textPrimary: "#0A2426",
    textSecondary: "#476264",
    textOnPrimary: "#FFFFFF",
  },
} as const;

export const YEAR_OPTIONS = [
  "1st Year",
  "2nd Year",
  "3rd Year",
  "4th Year",
  "Postgrad",
] as const;

export const DEPARTMENT_OPTIONS = [
  "School of Computer Sciences",
  "Computer Science",
  "School of Artificial Intelligence and Robotics",
  "School of Biosciences",
  "Biotechnology",
  "School of Chemical Sciences",
  "School of Pure and Applied Physics",
  "School of Mathematics and Statistics",
  "School of Behavioural Sciences",
  "Psychology",
  "School of International Relations and Politics",
  "School of Management and Business Studies",
  "Commerce & Management",
  "School of Letters",
  "Literature & Humanities",
  "School of Environmental Sciences",
  "School of Data Analytics",
  "Architecture",
  "Design",
  "Economics",
  "Mechanical Engineering",
  "Electronics & Communication",
] as const;

export const HOBBY_OPTIONS = [
  "Sketching",
  "Photography",
  "Badminton",
  "Guitar",
  "Football",
  "Chess",
  "Reading",
  "Cooking",
  "Cybersecurity CTF",
  "Cycling",
  "Film Making",
  "Journalism",
] as const;

export const PREFERRED_ACTIVITY_OPTIONS = [
  "Campus Chai & Walks",
  "Library Study Sessions",
  "Weekend Hackathons",
  "Art & Design Jams",
  "Inter-Department Sports",
  "Music & Open Mics",
  "Research Reading Groups",
  "Volunteering & Clubs",
] as const;

export const LOOKING_FOR_OPTIONS = [
  "Study Buddy",
  "Projects",
  "Hackathons",
  "Clubs",
  "Sports",
  "Music",
] as const;

export const GENDER_OPTIONS = [
  { value: "woman", label: "Woman" },
  { value: "man", label: "Man" },
  { value: "nonbinary", label: "Nonbinary" },
  { value: "trans_woman", label: "Trans Woman" },
  { value: "trans_man", label: "Trans Man" },
  { value: "genderqueer", label: "Genderqueer" },
  { value: "agender", label: "Agender" },
] as const;

export const PRONOUN_OPTIONS = [
  "she/her",
  "he/him",
  "they/them",
  "she/they",
  "he/they",
  "ze/hir",
] as const;

export const INTENTION_OPTIONS = [
  "Study Buddy",
  "Projects",
  "Hackathons",
  "Clubs",
  "Sports",
  "Music",
] as const;

export const LIFESTYLE_OPTIONS = {
  exercise: ["Active", "Sometimes", "Almost never"],
  drinking: ["Socially", "Frequently", "Rarely", "Never"],
  smoking: ["Never", "Socially", "Regularly"],
  cannabis: ["Never", "Socially", "Regularly"],
  politics: ["Progressive", "Moderate", "Conservative", "Apolitical", "Other"],
  religion: ["Agnostic", "Atheist", "Buddhist", "Christian", "Hindu", "Jewish", "Muslim", "Spiritual", "Other"],
  family_plans: ["Want someday", "Do not want", "Have and want more", "Have and complete", "Undecided"],
  star_sign: [
    "Aries", "Taurus", "Gemini", "Cancer", "Leo", "Virgo",
    "Libra", "Scorpio", "Sagittarius", "Capricorn", "Aquarius", "Pisces",
  ],
  education: ["High school", "Trade school", "In college", "Bachelor's", "Master's", "Doctorate"],
} as const;

export const PROFILE_PROMPT_QUESTIONS = [
  "Study spot you will always find me at...",
  "Ask me to team up on...",
  "Outside class I am usually...",
  "A campus club or event I never miss...",
  "I get disproportionately excited talking about...",
  "My favorite way to unwind after lectures...",
] as const;

export const OPENING_MOVE_PRESETS = [
  "Which spot on campus has the best chai or coffee?",
  "What project, club, or hackathon are you working on this semester?",
  "Library study session, campus walk, or badminton after class?",
  "What elective or hobby surprised you the most this year?",
] as const;

export const QUESTION_GAME_PROMPTS = [
  "What is a campus event or fest memory that always makes you smile?",
  "Which album or playlist gets you through assignment nights?",
  "What is your go-to team role in a project or hackathon?",
  "If you could start a new club on campus tomorrow, what would it be?",
  "What is an underrated hangout spot near Mahatma Gandhi University?",
] as const;

export const REPORT_REASONS: Array<{ value: string; label: string; description: string }> = [
  { value: "stolen_photo", label: "Fake or stolen photos", description: "Impersonation or misleading identity" },
  { value: "rude_or_abusive", label: "Harassment or abuse", description: "Disrespectful, threatening, or hateful behavior" },
  { value: "scammer", label: "Suspected scam", description: "Financial solicitation or suspicious external links" },
  { value: "spam", label: "Spam or promotion", description: "Unsolicited commercial or automated content" },
  { value: "inappropriate_content", label: "Inappropriate content", description: "Unsafe or explicit media or text" },
  { value: "underage", label: "Under 18", description: "Account appears below minimum age" },
  { value: "other", label: "Other", description: "Any other safety or policy issue" },
];

export const VERIFICATION_POSES = [
  "Hold up two fingers beside your cheek in clear lighting",
  "Rest your chin lightly on your right hand facing the camera",
  "Raise an open palm near your shoulder facing forward",
] as const;

export const CITY_COORDINATES: Record<string, { lat: number; lng: number }> = {
  "Bengaluru, IN": { lat: 12.9716, lng: 77.5946 },
  "Mumbai, IN": { lat: 19.076, lng: 72.8777 },
  "Delhi, IN": { lat: 28.6139, lng: 77.209 },
  "London, UK": { lat: 51.5072, lng: -0.1276 },
  "New York, US": { lat: 40.7128, lng: -74.006 },
  "San Francisco, US": { lat: 37.7749, lng: -122.4194 },
  "Tokyo, JP": { lat: 35.6762, lng: 139.6503 },
  "Singapore, SG": { lat: 1.3521, lng: 103.8198 },
};

export const LANGUAGE_OPTIONS = [
  "English",
  "Hindi",
  "Kannada",
  "Tamil",
  "Spanish",
  "French",
  "German",
  "Japanese",
  "Mandarin",
  "Arabic",
  "Portuguese",
] as const;

export const ETHNICITY_OPTIONS = [
  "South Asian",
  "East Asian",
  "Southeast Asian",
  "Black / African Descent",
  "Hispanic / Latino",
  "Middle Eastern",
  "White / Caucasian",
  "Indigenous",
  "Mixed / Multiracial",
  "Prefer not to say",
] as const;

export const SPEED_DATING_TOPICS = [
  "3-Min Blind Chat: Coffee & Culture",
  "Weekend Explorer Quick Match",
  "Creative Minds Speed Round",
] as const;

export const CHAT_GIFS = [
  { id: "wave", label: "Wave", emoji: "👋", text: "Sending a friendly wave!" },
  { id: "coffee", label: "Coffee?", emoji: "☕", text: "Up for coffee this week?" },
  { id: "spark", label: "Spark", emoji: "⚡", text: "Instant good energy!" },
  { id: "cheers", label: "Cheers", emoji: "🥂", text: "Here is to great conversation!" },
  { id: "laugh", label: "Laughing", emoji: "😂", text: "That actually made me laugh out loud!" },
  { id: "mindblown", label: "Amazing", emoji: "🤩", text: "Wait, tell me more about that!" },
] as const;

export const BFF_PLAN_CATEGORIES = [
  "Outdoors & Coffee",
  "Games & Social",
  "Food & Street Markets",
  "Running & Fitness",
  "Art & Film",
] as const;

export const SPOTIFY_ARTIST_SUGGESTIONS = [
  "Khruangbin",
  "Fred again..",
  "Laufey",
  "Nils Frahm",
  "Tame Impala",
  "Japanese Breakfast",
  "Prateek Kuhad",
  "Bonobo",
  "Norah Jones",
] as const;
