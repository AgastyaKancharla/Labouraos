import { screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { mockApi, renderScreen, signInAs } from '../../../test/utils';
import { business, listPage, seeker } from '../_lists/fixtures';
import MyBusinesses from '../CA-MyBusinesses/LegacyMyBusinesses';
import MyJobSeekers from '../CA-MyJobSeekers/LegacyMyJobSeekers';
import Search from './index';

/** Owner, 26 Dec 2026: a "More" menu with Ask to delete on person and business rows of the call agent lists and search. */
const found = {
  query: 'Ramesh',
  kind: 'name',
  counts: { all: 3, job_seeker: 1, business: 1, referral: 1, vacancy: 0, placement: 0 },
  results: [
    { type: 'job_seeker', id: 'js1', code: 'JS-00198', name: 'Ramesh Gowda', maskedPhone: '******4412', status: 'active', trade: 'Electrician', locality: null, openRef: 'JS-00198', extra: {} },
    { type: 'business', id: 'b1', code: 'BZ-00207', name: 'Ramesh Stores', maskedPhone: '******1111', status: 'verified', trade: null, locality: 'Jayanagar', openRef: 'BZ-00207', extra: {} },
    { type: 'referral', id: 'rf1', code: 'RF-00031', name: 'Ramesh P', maskedPhone: '******2222', status: 'active', trade: null, locality: null, openRef: 'RF-00031', extra: {} },
  ],
};

describe('Ask to delete menus on call agent lists', () => {
  it('search: job seeker and business rows have the menu, a referral partner row does not', async () => {
    mockApi({ 'GET /search': found });
    signInAs('call_agent');
    renderScreen(<Search />, { portal: 'call-agent', path: '/call-agent/search?q=Ramesh' });
    await screen.findByRole('link', { name: /Ramesh Gowda/ });
    expect(screen.getByTestId('delete-menu-JS-00198')).toBeInTheDocument();
    expect(screen.getByTestId('delete-menu-BZ-00207')).toBeInTheDocument();
    expect(screen.queryByTestId('delete-menu-RF-00031')).toBeNull();
  });

  it('search: a role that cannot delete or ask sees no menu', async () => {
    mockApi({ 'GET /search': found });
    signInAs('quality_auditor');
    renderScreen(<Search />, { portal: 'call-agent', path: '/call-agent/search?q=Ramesh' });
    await screen.findByRole('link', { name: /Ramesh Gowda/ });
    expect(screen.queryByTestId('delete-menu-JS-00198')).toBeNull();
  });

  it('My job seekers: every row has it', async () => {
    mockApi({ 'GET /call-work/my/job-seekers': listPage([seeker(), seeker({ id: 'js2', code: 'JS-00102', name: 'Pooja Nair' })]) });
    signInAs('call_agent');
    renderScreen(<MyJobSeekers />, { portal: 'call-agent', path: '/call-agent/my/job-seekers' });
    await screen.findByTestId('seeker-row-JS-00101');
    expect(screen.getByTestId('delete-menu-JS-00101')).toBeInTheDocument();
    expect(screen.getByTestId('delete-menu-JS-00102')).toBeInTheDocument();
  });

  it('My businesses: every row has it', async () => {
    mockApi({ 'GET /call-work/my/businesses': listPage([business()]) });
    signInAs('call_agent');
    renderScreen(<MyBusinesses />, { portal: 'call-agent', path: '/call-agent/my/businesses' });
    await screen.findByText('Sri Sweets');
    expect(screen.getByTestId('delete-menu-BZ-00201')).toBeInTheDocument();
  });
});
