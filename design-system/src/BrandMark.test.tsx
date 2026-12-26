import { render, screen } from '@testing-library/react';
import { expect, it } from 'vitest';
import { BrandMark } from './BrandMark';
it('G1 approved orchestration mark geometry and accessibility', () => {
  const { container } = render(<><BrandMark /><BrandMark variant="light" label="Agent Office" /><BrandMark variant="dark" /></>);
  const svg = container.querySelectorAll('svg');
  expect(svg).toHaveLength(3);
  expect(svg[0]).toHaveAttribute('aria-hidden', 'true');
  expect(screen.getByRole('img', { name: 'Agent Office' })).toBe(svg[1]);
  expect(svg[0]).toHaveAttribute('viewBox', '0 0 190 190');
  expect(svg[1]).toHaveAttribute('viewBox', '0 0 200 200');
  for (const mark of svg) {
    expect(mark.querySelector('path')).toHaveAttribute('d', 'M100 38 L167 151 H33 Z');
    expect([...mark.querySelectorAll('circle')].map((node) => [node.getAttribute('cx'), node.getAttribute('cy'), node.getAttribute('r')])).toEqual([['100','38','29'],['167','151','29'],['33','151','29']]);
    expect(mark.querySelector('script, foreignObject, use, image, [href]')).toBeNull();
  }
  expect(svg[0].querySelector('rect')).toHaveAttribute('fill', '#142A4C');
  expect(svg[1].querySelector('path')).toHaveAttribute('stroke', '#142A4C');
  expect(svg[2].querySelector('path')).toHaveAttribute('stroke', '#FFFFFF');
});
