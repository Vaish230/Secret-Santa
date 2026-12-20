export interface ExchangeEvent {
  id: string;
  name: string;
  organization: string;
  environment: string;
  tone: string;
  status: 'Active' | 'Scheduled' | 'Completed';
  date: string;
  participantsCount: number;
  restrictionsCount: number;
  budgetLabel: string;
  drawStatus: 'Generated' | 'Pending';
}

export const SAMPLE_EVENTS: ExchangeEvent[] = [
  {
    id: 'evt-corp-2026',
    name: 'Annual Engineering & Product Gift Exchange 2026',
    organization: 'Acme Corp — Technology Division',
    environment: 'Corporate / Office',
    tone: 'Professional & Warm',
    status: 'Active',
    date: '25 Dec, 2026',
    participantsCount: 24,
    restrictionsCount: 4,
    budgetLabel: '₹500 – ₹1,000',
    drawStatus: 'Generated',
  },
  {
    id: 'evt-leadership-2026',
    name: 'Operations & People Team Winter Exchange',
    organization: 'Acme Corp — Operations',
    environment: 'Department / Team',
    tone: 'Light-hearted',
    status: 'Scheduled',
    date: '22 Dec, 2026',
    participantsCount: 14,
    restrictionsCount: 2,
    budgetLabel: '₹1,000 – ₹1,500',
    drawStatus: 'Pending',
  },
];

export interface GiftSuggestion {
  id: string;
  title: string;
  category: 'Tech & Desk' | 'Books' | 'Wellness & Care' | 'Accessories' | 'Gourmet';
  price: number;
  budgetTier: '500-1000' | '1000-2500' | '2500+';
  matchReason: string;
  matchScore: number;
}

export const GIFT_SUGGESTIONS: GiftSuggestion[] = [
  {
    id: 'gift-1',
    title: 'Insulated Ceramic Desk Mug & Coaster Set',
    category: 'Accessories',
    price: 699,
    budgetTier: '500-1000',
    matchReason: 'Sample suggestion; confirm it fits your recipient’s shared preferences.',
    matchScore: 96,
  },
  {
    id: 'gift-2',
    title: 'The Design of Everyday Things (Hardcover)',
    category: 'Books',
    price: 749,
    budgetTier: '500-1000',
    matchReason: 'Sample suggestion; confirm it fits your recipient’s shared preferences.',
    matchScore: 94,
  },
  {
    id: 'gift-3',
    title: 'Compact Wireless Desk Charger Pad',
    category: 'Tech & Desk',
    price: 949,
    budgetTier: '500-1000',
    matchReason: 'Sample suggestion; confirm it fits your recipient’s shared preferences.',
    matchScore: 91,
  },
  {
    id: 'gift-4',
    title: 'Artisanal Winter Tea & Honey Gift Box',
    category: 'Gourmet',
    price: 850,
    budgetTier: '500-1000',
    matchReason: 'Sample suggestion; confirm it fits your recipient’s shared preferences.',
    matchScore: 89,
  },
  {
    id: 'gift-5',
    title: 'Aromatherapy Soy Candle & Hand Care Set',
    category: 'Wellness & Care',
    price: 1299,
    budgetTier: '1000-2500',
    matchReason: 'Sample suggestion; confirm it fits your recipient’s shared preferences.',
    matchScore: 88,
  },
  {
    id: 'gift-6',
    title: 'Ergonomic Aluminium Laptop Riser',
    category: 'Tech & Desk',
    price: 1499,
    budgetTier: '1000-2500',
    matchReason: 'Sample suggestion; confirm it fits your recipient’s shared preferences.',
    matchScore: 93,
  },
];

export interface LeaderboardEntry {
  rank: number;
  name: string;
  department: string;
  points: number;
  badge: string;
}

export const LEADERBOARD_ENTRIES: LeaderboardEntry[] = [
  { rank: 1, name: 'Rahul Sharma', department: 'Platform Engineering', points: 140, badge: 'Top Organizer' },
  { rank: 2, name: 'Priya Nair', department: 'Product Design', points: 125, badge: 'Thoughtful Giver' },
  { rank: 3, name: 'Amit Verma', department: 'Data Science', points: 110, badge: 'Quiz Champion' },
  { rank: 4, name: 'Sneha Kulkarni', department: 'Product Management', points: 95, badge: 'Early Bird' },
  { rank: 5, name: 'Rohan Deshmukh', department: 'Customer Success', points: 80, badge: 'Team Spirit' },
];
