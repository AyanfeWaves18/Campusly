import { departments as CRAWFORD } from "./options.js";
import { SCHOOL_LISTS } from "./schoolLists.js";
import { SCHOOL_LISTS_2 } from "./schoolLists2.js";
import { SCHOOL_LISTS_3 } from "./schoolLists3.js";
import { SCHOOL_LISTS_4 } from "./schoolLists4.js";
import { SCHOOL_LISTS_5 } from "./schoolLists5.js";

// What each school really offers. Crawford is here; every other school lives in schoolLists.js.
const BY_UNI = {
  "Crawford University": CRAWFORD,
  ...SCHOOL_LISTS,
  ...SCHOOL_LISTS_2,
  ...SCHOOL_LISTS_3,
  ...SCHOOL_LISTS_4,
  ...SCHOOL_LISTS_5,
};

// Until a school's own list is added, its students see this shared list of common courses.
const SHARED = [
  "Accounting",
  "Actuarial Science",
  "Adult Education",
  "Agricultural Economics",
  "Agricultural Engineering",
  "Agricultural Extension and Rural Development",
  "Agriculture",
  "Agronomy",
  "Anatomy",
  "Animal Science",
  "Anthropology",
  "Arabic and Islamic Studies",
  "Architecture",
  "Banking and Finance",
  "Biochemistry",
  "Biology",
  "Biomedical Technology",
  "Biotechnology",
  "Botany",
  "Building Technology",
  "Business Administration",
  "Business Management",
  "Cell Biology and Genetics",
  "Chemical Engineering",
  "Chemistry",
  "Christian Religious Studies",
  "Civil Engineering",
  "Community Health",
  "Computer Engineering",
  "Computer Science",
  "Creative Arts",
  "Criminology",
  "Crop Science",
  "Cyber Security",
  "Dentistry and Dental Surgery",
  "Early Childhood Education",
  "Economics",
  "Education (Arts)",
  "Education (Sciences)",
  "Education (Social Sciences)",
  "Educational Management",
  "Electrical and Electronics Engineering",
  "Electronic and Computer Engineering",
  "Employment Relations and Human Resource Management",
  "English",
  "Entrepreneurship",
  "Environmental Management",
  "Estate Management",
  "Finance",
  "Fine and Applied Arts",
  "Fisheries and Aquaculture",
  "Food Science and Technology",
  "Forestry and Wildlife Management",
  "French",
  "Geography",
  "Geology and Mineral Sciences",
  "Geophysics",
  "Guidance and Counselling",
  "Health Education",
  "Health Information Management",
  "History",
  "Hospitality and Tourism Management",
  "I.C.T",
  "Industrial Chemistry",
  "Industrial Mathematics",
  "Industrial Relations and Personnel Management",
  "Information Systems",
  "Information Technology",
  "Insurance",
  "International Relations",
  "Law",
  "Library and Information Science",
  "Linguistics",
  "Marine Biology",
  "Marine Engineering",
  "Marketing",
  "Mass Communication",
  "Materials and Metallurgical Engineering",
  "Mathematics",
  "Mechanical Engineering",
  "Mechatronics Engineering",
  "Medical Biochemistry",
  "Medical Laboratory Science",
  "Medical Rehabilitation",
  "Medicine and Surgery",
  "Microbiology",
  "Mining Engineering",
  "MLS",
  "Music",
  "Nursing",
  "Nutrition and Dietetics",
  "Optometry",
  "Peace and Conflict Studies",
  "Petroleum Engineering",
  "Pharmacology",
  "Pharmacy",
  "Philosophy",
  "Physical and Health Education",
  "Physics",
  "Physiology",
  "Physiotherapy",
  "Plant Science and Biotechnology",
  "Political Science",
  "Primary Education",
  "Psychology",
  "Public Administration",
  "Public Health",
  "Public Health Technology",
  "Quantity Surveying",
  "Radiology",
  "Religious Studies",
  "Science Laboratory Technology",
  "Social Work",
  "Sociology",
  "Software Engineering",
  "Soil Science",
  "Special Education",
  "Statistics",
  "Surveying and Geoinformatics",
  "Systems Engineering",
  "Telecommunications Engineering",
  "Theatre and Film Studies",
  "Transport Management",
  "Urban and Regional Planning",
  "Veterinary Medicine",
  "Vocational and Technical Education",
  "Zoology",
  "Other",
];

export const hasOwnList = (uni) => !!BY_UNI[uni];

// Every department from every school, once each, A to Z. "Other" is left out.
let ALL_CACHE = null;
export function allDepartments() {
  if (ALL_CACHE) return ALL_CACHE;
  const seen = new Map();
  for (const list of [SHARED, ...Object.values(BY_UNI)]) {
    for (const d of list) {
      if (d === "Other" || d === "Any department") continue;
      const k = d.toLowerCase();
      if (!seen.has(k)) seen.set(k, d);
    }
  }
  ALL_CACHE = [...seen.values()].sort((a, b) => a.localeCompare(b));
  return ALL_CACHE;
}

// The departments to show for a school. "Other" is always last, in case a course is missing.
export function departmentsFor(uni) {
  const list = BY_UNI[uni] || SHARED;
  return list.includes("Other") ? list : [...list, "Other"];
}