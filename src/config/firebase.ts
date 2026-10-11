// src/config/firebase.ts
import firestore from '@react-native-firebase/firestore';
import auth from '@react-native-firebase/auth';

// The Native SDK automatically initializes itself using the google-services.json file inside your APK.
export const db = firestore();
export const firebaseAuth = auth();