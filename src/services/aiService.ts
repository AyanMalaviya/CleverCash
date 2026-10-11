// src/services/aiService.ts
import { Category } from '../types/database';

// Note: Keeping your exact model string as requested
const geminiModel = 'gemini-3.5-flash-lite'; 

export const guessCategoryWithAI = async (transactionTitle: string, categories: Category[]): Promise<number | null> => {
    const apiKey = process.env.EXPO_PUBLIC_GEMINI_API_KEY;
    
    if (!apiKey || !transactionTitle?.trim() || !categories || categories.length === 0) {
        return null; 
    }

    // --- FIX: Create an AbortController to kill requests that take too long ---
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), 5000); // 5 second strict timeout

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

        const response = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${geminiModel}:generateContent?key=${apiKey}`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
                contents: [{ parts: [{ text: prompt }] }],
                generationConfig: { temperature: 0.0, maxOutputTokens: 5 }
            }),
            signal: controller.signal // --- FIX: Attach the abort signal here ---
        });

        // --- FIX: Clear the timeout immediately when we get a response ---
        clearTimeout(timeoutId);

        if (!response.ok) {
            // --- FIX: Helpful logging so you know exactly why it failed ---
            if (response.status === 429) {
                console.warn("Gemini Error 429: You hit the free tier rate limit! Falling back to Uncategorized.");
            } else {
                console.warn(`Gemini Error ${response.status}: API rejected the request.`);
            }
            return null;
        }

        const data = await response.json();
        const aiResponseText = data.candidates?.[0]?.content?.parts?.[0]?.text?.trim();

        // --- FIX: More robust number extraction to prevent JSON parsing crashes ---
        if (aiResponseText && !aiResponseText.toUpperCase().includes("NULL")) {
            const match = aiResponseText.match(/\d+/);
            if (match) {
                const guessedId = parseInt(match[0], 10);
                if (!isNaN(guessedId)) return guessedId; 
            }
        }
        
        return null; 
    } catch (error: any) {
        // --- FIX: Clear timeout just in case it failed early ---
        clearTimeout(timeoutId);

        // --- FIX: Catch the specific AbortError so we know it timed out ---
        if (error.name === 'AbortError') {
            console.warn("Gemini Request Timed Out (Took longer than 5 seconds). Falling back to Uncategorized.");
        } else {
            console.error("AI Categorization failed:", error.message);
        }
        
        return null; 
    }
};