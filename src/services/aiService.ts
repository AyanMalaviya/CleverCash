// src/services/aiService.ts
import * as Crypto from 'expo-crypto';
import { posthog } from '../config/posthog';
import { Category } from '../types/database';

const aiSessionId = Crypto.randomUUID();
// Note: Keeping your exact model string as requested
const geminiModel = 'gemini-3.5-flash-lite'; 

export const guessCategoryWithAI = async (transactionTitle: string, categories: Category[]): Promise<number | null> => {
    const apiKey = process.env.EXPO_PUBLIC_GEMINI_API_KEY;
    
    if (!apiKey || !transactionTitle?.trim() || !categories || categories.length === 0) {
        return null; 
    }

    const traceId = Crypto.randomUUID();
    const requestStartedAt = Date.now();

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

            posthog?.capture('$ai_generation', {
                $ai_trace_id: traceId,$ai_session_id: aiSessionId,
                $ai_span_id: Crypto.randomUUID(),$ai_span_name: 'guess_transaction_category',
                $ai_model: geminiModel,$ai_provider: 'gemini',
                $ai_latency: (Date.now() - requestStartedAt) / 1000,$ai_http_status: response.status,
                $ai_is_error: true,$ai_temperature: 0,
                $ai_max_tokens: 5,$ai_stream: false,
            });
            return null;
        }

        const data = await response.json();
        const aiResponseText = data.candidates?.[0]?.content?.parts?.[0]?.text?.trim();

        posthog?.capture('$ai_generation', {$ai_trace_id: traceId,
            $ai_session_id: aiSessionId,$ai_span_id: Crypto.randomUUID(),
            $ai_span_name: 'guess_transaction_category',$ai_model: geminiModel,
            $ai_provider: 'gemini',$ai_output_choices: aiResponseText ? [{ role: 'assistant', content: aiResponseText }] : [],
            $ai_input_tokens: data.usageMetadata?.promptTokenCount,
            $ai_output_tokens: data.usageMetadata?.candidatesTokenCount,
            $ai_latency: (Date.now() - requestStartedAt) / 1000,$ai_http_status: response.status,
            $ai_temperature: 0,
            $ai_max_tokens: 5,$ai_stream: false,
        });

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

        posthog?.capture('$ai_generation', {
            $ai_trace_id: traceId,$ai_session_id: aiSessionId,
            $ai_span_id: Crypto.randomUUID(),$ai_span_name: 'guess_transaction_category',
            $ai_model: geminiModel,$ai_provider: 'gemini',
            $ai_latency: (Date.now() - requestStartedAt) / 1000,$ai_is_error: true,
            $ai_error: error.name === 'AbortError' ? 'timeout' : 'request_failed',$ai_temperature: 0,
            $ai_max_tokens: 5,$ai_stream: false,
        });
        
        return null; 
    }
};