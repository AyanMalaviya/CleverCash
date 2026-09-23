// src/services/aiService.ts
import { Category } from '../types/database';

export const guessCategoryWithAI = async (transactionTitle: string, categories: Category[]): Promise<number | null> => {
    const apiKey = process.env.EXPO_PUBLIC_GEMINI_API_KEY;
    
    // Check if we have what we need
    if (!apiKey || !transactionTitle?.trim() || !categories || categories.length === 0) {
        return null; 
    }

    try {
        const categoryList = categories.map(c => `ID: ${c.id}, Name: ${c.name}`).join('\n');

        const prompt = `
        You are a strict financial categorizer.
        Here are my available categories:
        ${categoryList}
        
        Analyze this transaction title: "${transactionTitle}".
        Return ONLY the numerical ID of the best matching category. 
        If nothing matches well, return the word NULL. Do not include any formatting, markdown, asterisks, or extra text.
        `;

        const response = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/gemini-3.5-flash-lite:generateContent?key=${apiKey}`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
                contents: [{ parts: [{ text: prompt }] }],
                generationConfig: { temperature: 0.0, maxOutputTokens: 5 }
            })
        });

        if (!response.ok) return null;

        const data = await response.json();
        const aiResponseText = data.candidates?.[0]?.content?.parts?.[0]?.text?.trim();

        if (aiResponseText && !aiResponseText.includes("NULL")) {
            const match = aiResponseText.match(/\d+/);
            if (match) {
                const guessedId = parseInt(match[0], 10);
                if (!isNaN(guessedId)) return guessedId; 
            }
        }
        
        return null; 
    } catch (error) {
        console.error("AI Categorization failed:", error);
        return null; 
    }
};