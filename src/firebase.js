import { initializeApp } from "firebase/app";
import { getDatabase } from "firebase/database";
import { getAuth } from "firebase/auth";

// ✅ VOTRE CONFIGURATION FIREBASE
const firebaseConfig = {
  apiKey: "AIzaSyBCNqeaSKEJpSUEhYAljCG8pqgcKhlT8DE",
  authDomain: "realtimechatapp-a4513.firebaseapp.com",
  databaseURL: "https://realtimechatapp-a4513-default-rtdb.firebaseio.com",
  projectId: "realtimechatapp-a4513",
  storageBucket: "realtimechatapp-a4513.firebasestorage.app",
  messagingSenderId: "1027024293986",
  appId: "1:1027024293986:web:fcbc658d594f3f48d6013b",
  measurementId: "G-9N8PVTH2ZR"
};

// Initialiser Firebase
const app = initializeApp(firebaseConfig);

// Services Firebase
export const db = getDatabase(app);
export const auth = getAuth(app);

export default app;