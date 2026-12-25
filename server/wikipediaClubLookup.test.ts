import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { searchGermanWikipediaClub } from './wikipediaClubLookup';

describe('searchGermanWikipediaClub', () => {
  it('fetches exact club REST summary and optional league context with verified URLs', async () => {
    const mockFetch = (async (input: string | URL | Request) => {
      const url = String(input);
      assert.ok(url.startsWith('https://de.wikipedia.org/'));
      if (url.includes('/api/rest_v1/page/summary/SV_Meppen')) {
        return new Response(
          JSON.stringify({
            type: 'standard',
            title: 'SV Meppen',
            description: 'deutscher Fußballverein',
            extract:
              'Der SV Meppen ist ein deutscher Fußballverein aus dem Emsland in der Regionalliga Nord.',
            content_urls: {
              desktop: { page: 'https://de.wikipedia.org/wiki/SV_Meppen' },
            },
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }
      if (url.includes('/api/rest_v1/page/summary/Regionalliga_Nord')) {
        return new Response(
          JSON.stringify({
            type: 'standard',
            title: 'Regionalliga Nord',
            extract: 'Die Regionalliga Nord ist eine vierthöchste deutsche Fußballspielklasse.',
            content_urls: {
              desktop: { page: 'https://de.wikipedia.org/wiki/Regionalliga_Nord' },
            },
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }
      return new Response('not found', { status: 404 });
    }) as typeof fetch;

    const results = await searchGermanWikipediaClub('SV Meppen', 'Regionalliga Nord', mockFetch);
    assert.equal(results.length, 2);
    assert.equal(results[0].title, 'Wikipedia: SV Meppen');
    assert.equal(results[0].url, 'https://de.wikipedia.org/wiki/SV_Meppen');
    assert.ok(results[0].extract.includes('Regionalliga Nord'));
  });

  it('falls back to opensearch when exact REST title misses', async () => {
    const mockFetch = (async (input: string | URL | Request) => {
      const url = String(input);
      if (url.includes('action=opensearch')) {
        return new Response(
          JSON.stringify(['Carl Zeiss Jena', ['FC Carl Zeiss Jena'], [''], ['https://de.wikipedia.org/wiki/FC_Carl_Zeiss_Jena']]),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }
      if (url.includes('/api/rest_v1/page/summary/FC_Carl_Zeiss_Jena')) {
        return new Response(
          JSON.stringify({
            type: 'standard',
            title: 'FC Carl Zeiss Jena',
            extract: 'Der FC Carl Zeiss Jena ist ein Fußballverein aus Thüringen in der Regionalliga Nordost.',
            content_urls: {
              desktop: { page: 'https://de.wikipedia.org/wiki/FC_Carl_Zeiss_Jena' },
            },
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }
      return new Response('not found', { status: 404 });
    }) as typeof fetch;

    const results = await searchGermanWikipediaClub('Carl Zeiss Jena', undefined, mockFetch);
    assert.equal(results.length, 1);
    assert.equal(results[0].title, 'Wikipedia: FC Carl Zeiss Jena');
  });

  it('does not falsely return a league article when the club itself is not found', async () => {
    const mockFetch = (async (input: string | URL | Request) => {
      const url = String(input);
      if (url.includes('action=opensearch')) {
        return new Response(JSON.stringify(['SV Kleindorf', [], [], []]), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      if (url.includes('/api/rest_v1/page/summary/Kreisliga')) {
        return new Response(
          JSON.stringify({
            type: 'standard',
            title: 'Kreisliga',
            extract: 'Die Kreisliga ist eine Spielklasse im deutschen Amateurfußball.',
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }
      return new Response('not found', { status: 404 });
    }) as typeof fetch;

    const results = await searchGermanWikipediaClub('SV Kleindorf 1999', 'Kreisliga', mockFetch);
    assert.deepEqual(results, []);
  });

  it('handles network failures gracefully by returning an empty array', async () => {
    const failingFetch = (async () => {
      throw new Error('network error');
    }) as typeof fetch;

    const results = await searchGermanWikipediaClub('SV Meppen', undefined, failingFetch);
    assert.deepEqual(results, []);
  });
});
