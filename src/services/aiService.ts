// src/services/aiService.ts
import { getCategories } from '../database/services';

export const guessCategoryWithAI = async (transactionTitle: string): Promise<number | null> => {
    const apiKey = process.env.EXPO_PUBLIC_GEMINI_API_KEY;
    
    if (!apiKey || !transactionTitle?.trim()) {
        return null; 
    }

    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), 6000);

    try {
        const categories = await getCategories();
        if (!categories || categories.length === 0) return null;

        const categoryList = categories.map(c => `ID: ${c.id}, Name: ${c.name}`).join('\n');

        const prompt = `
        You are a strict financial categorizer.
        Here are my available categories:
        ${categoryList}
        
        Analyze this transaction title: "${transactionTitle}".
        Return ONLY the numerical ID of the best matching category. 
        If nothing matches well, return the word NULL. Do not include any formatting, markdown, asterisks, or extra text.
        `;

        // Updated to use Google's official Flash Lite model designation (gemini-3.5-flash-lite)
        const response = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/gemini-3.5-flash-lite:generateContent?key=${apiKey}`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
                contents: [{ parts: [{ text: prompt }] }],
                generationConfig: {
                    temperature: 0.0,
                    maxOutputTokens: 5
                }
            }),
            signal: controller.signal
        });

        clearTimeout(timeoutId);

        if (!response.ok) {
            throw new Error(`AI Server Error: ${response.status}`);
        }

        const data = await response.json();
        const aiResponseText = data.candidates?.[0]?.content?.parts?.[0]?.text?.trim();

        if (aiResponseText && !aiResponseText.includes("NULL")) {
            const match = aiResponseText.match(/\d+/);
            if (match) {
                const guessedId = parseInt(match[0], 10);
                if (!isNaN(guessedId)) {
                    return guessedId;
                }
            }
        }
        
        return null; 
    } catch (error) {
        clearTimeout(timeoutId);
        console.error("AI Categorization failed:", error);
        throw error; // Rethrow to let the UI catch it and show the "Add Later" prompt
    }
};