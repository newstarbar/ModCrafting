#!/usr/bin/env node
import { build } from 'esbuild'
import { copyFile, cp, mkdir, readFile, rm, writeFile } from 'node:fs/promises'
import { existsSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { createHash } from 'node:crypto'
import { parseArgs } from 'node:util'
import { builtinModules } from 'node:module'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..')
const plugin = path.join(root, 'plugins', 'modcrafting-fabric')
const packageJson = JSON.parse(await readFile(path.join(root, 'package.json'), 'utf8'))
const version = packageJson.version
const { values } = parseArgs({ options: { 'out-dir': { type: 'string' } } })
const outRoot = values['out-dir'] ? path.resolve(values['out-dir']) : path.join(root, 'temp', 'texture-plugin', 'modcrafting-texture')
const dist = path.join(outRoot, 'dist')

const view = await build({
  entryPoints: [path.join(root, 'packages/modcrafting-view/src/texture-main.tsx')],
  absWorkingDir: root, bundle: true, platform: 'browser', format: 'esm', target: 'es2023',
  jsx: 'automatic', jsxImportSource: 'react', minify: true, legalComments: 'eof',
  define: { 'process.env.NODE_ENV': '"production"' }, write: false, metafile: true
})
if (Object.values(view.metafile.outputs).some((output) => output.imports.some((entry) => entry.external))) throw new Error('Texture view has an external runtime dependency')
if (/React\.createElement/.test(view.outputFiles[0].text)) throw new Error('Texture view bundle contains classic React.createElement')
const brandLogoDataUrl = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAEAAAABACAYAAACqaXHeAAAfqklEQVR42uWbd5SdV3nuf+/eXzl1ZjRNvdiSbUlusuWGjTDFOBgbgwHTiTH1QkiBtJubFRIWN+SyyIUkJCGFAAaDMaYEYgM2TcbGwpYsybasXkfSaPqcfs5X9t73j++MJHMNi2Jyk9yzRmvNmaWvPG993rLh/81HAE8phVIKwOv+7b/8RwAtShAlACWgfNr3/7KCEMATJSit5oC/d/UVq4+uedaaY8DvA31KqX93Qci/w/2VUmIQwRpbAt509qVn/861t16z8vIbLgOBR7+1lW998r6R3Zt2fwz4hFKq4nA46zzAAO4/mwDmTD2VU8DfunL9yne/6C3XrrzsxZeQL+VMs9JSIkJpoGQ6jba39d5tfOMT947s3rTnH4GPK6Vmf9WCkF+FxkWJ6QLPAbeuufSc333pO65feeGL1qHz2jSrbbGpUdrTIOCMBaVcWM7Zer2tt927je9++jsj+x7e+zddi6gCWGs1YJ9JQcivCHgeeNPq9Wf91kvffv3qq19+FeW+kmlWW9Jot1UziTDOokRwQGIMiTGY1KK0csV5RdNpdrxt927je5/6zpH9m/d/DPik0moW57DPoEXIMww8BG4556JV73np269f/bybN1DqLZp6pSFpkiqlNZ5SOOeodFp00pjUWqIkxQEi2evY1CJKuYGhPltA663f3MpXP373yBObnvwo8AmlVcM5h7Pul7YI+aWAixhRJ039dasuXPmel73tuvNe8Orn0ttfNvVKQ5I4VaJPPcZYRzuOiNIYi0O6CBJjSVKDdRB4HvMKBYqej9LalfqKptXoePd/9UH+9R/uObDzkd1/BXz6mRCE/JLAA+CWJWuXvuc173rpmmtedTWl/rJpVJpiUqO6KQ/rMqCtJKbWaeGcRSmFINk7i3T/j5DzAsq5HJ5SWOtwDqyxiBJX7i/bTqOlv33XD/jS33/twOHHDn+kK4jWLyoI+QVN3Qdeu/CcRb+//hVXnnfei9ZxxrJFZkFYkJzWyqkuIHf65Q7nHO00oRl3SK3tmrxDUOSDgJIf4GsP4yy2e61zAA4lCmMMzTSxTZ262ema3v7NrTzw+Y17j2w//BHgdqVV8+cVxM8iAP1jwN80fNbC317/8ivOveDFF1PoK5l2rS2ddqwCX7O4fx5LB/vJBT50tUr3TUTIgDhLI+rQSiIC7VMOcwTawzqHw9H9wTmHCIgoWnHMRL1GI+rgjMPzPZvvLbh2ram3fuNRfvi5Hxw4/NihjwH//PNYhPxU4KdM3QNet3ztst+98KbLLlj5/HPpHew1Ua0jaWKU1llgi9IUJcK5SxaxdLCf1JjuQ+Tkk9wpcyK1BiWCVprUmJNv6bq/aVF00pTJep1qq4XFoU+6Dhhj0J62hb6Ca1Qbets9j7L5Cw/t3rdt/0eBzyitOqcJwvxcAlBaYY3VwOuXrl76nl+79Zp1z7n5KvK9RXNoZFwmZ2sKEZQoEmPwPc2SgX7OGBogH/gYY09qcQ7QHMDsmpTZVoPYGHrzRUpBDusc1hm0UhjrmGk2mWzUSVKDp/VJ4CLZm2cB1JEmhkIhtGcsXuhsK9Ib73qQez7xrV17t+//qzlBWGuf1g7kp3x/5aJVi/7w1269Zv3zXr2BefPnmUalIWmcEZhGFHF8ukIrSlg0r48zhgfozRcw1mKt7b4l3SBosc6hREitox61qLZbxKklSaFaUyhb4KwlBXpKinqnyUS1RidNUEqhRMAJpxlSZgHO4WtFX6HAvEIBsQ7Rypbn9bjaTFVvvOtBvvaP9+w8uOPQh4A7gBSeoosfE4BDHI6+4b47bvrNG179wl9/HuX+HtOqtiVJjNJeZuqJNWhR9OZKlPw8WkNkYqwle9mnGDIopbDOUm23aURtOmlKnDqiCI4f95kdn0/R72GidZiVZ9ToGUjJhxqcnOQHc24kgLEWEOYVCswr5PG0wpHFGxGFSQ2er22xt+ia1Yb+9uc3cvv/+uK9559z3g0bN240Xb7h5qquk8IQLU6s6PnnrXj2wFXn2VacWr/W8qx1iBKMNYgI83JlBvNlSkEeJUJsUrRomknnKQxPiSAi1KMOU/U6zTgCBIei3RGOHvE5sneIt1x/FRee1c8H/snne/c/yrnndpi/UDM8WMD3hNTMBUeHBUq5HMOlMqUwxDpLajP+kCUMiyjBOqs69Rb1VmzyF51NuGjgsvvvvz9UWjVPV7x+igBEwKGKw31v14vnD+7dP06SWBkaKJELPUIdsqg0wIJSH0E3Xc0BzmmfQPtYMgtRInTSlPF6lcl6jdgarBM6iaXWcBw54nN41xBvfckGli/vZ6pmuf7ZSzm4Hx7fN4HoFvVWHU8LhbyPdOPNwt4+FvX2EnoaY7MsoUWhlQIcFkcY+nSSlIe3HeGb390hI8dn1NQTB2caY9N/KyJJl3/x4xZweiBQYRiQRjHbdxzn4NEZnn/5OTz33LUooBlFmVkKpyKyMwRKM5jrYabTYKQ6RaXdyvI9grXQSQztDhw9EnBs7xDvuGkDy5b188S+FOOEKIX3vvky/vo2Ycveh1h5ToVD8QxTswErFg1wwfLFBNqjk6TISersTqbPXOBjnWPX4XF+8PA+JqcbhJ4mX8zjQD1tqntaCxjqe/fCS87qd8Y5P/CkEyUcnalwZGqG3mKe4b4eHJbU2JO+qUUTG8N4s8JEq0Ji0yznW4hTRye2NJtw5GDI0T3DvOOmDSxZOsCOvQYlCi3CdMWROrhuwxKmJxX7j40yrz8lNSlTlQbVZptSPqSnmMc51yVMDu0pgsDjxFSDjY/u59Gdx2jUOoShl3EJz5OxbXsbjbGZj/1MFnAyd3e5u9aaIPA5ND7FyMQM61YsYcN5qxjqLRMlhjhNmY6qTLdrRCbpAlKIBucr2lFMveY4cihg9MAw73rVc1i0pJ8n9hg8LbjMvfG1cPSExQ8g5y2kMePTWQT5skJpODw+zbHJWVYuHubc5QspF0JQQqXaYtveUXYdGstqCd8j1hqTWrDgrMM58X5M4T9dANYqnNM4mwW0NIEgCHDOsvnAYXaOjHLpGSs4b/UiqqZBrdVGieApjXUZ/49SS7vjiKOA0aM+Jw708e7XPJvhBfPYudeg1akklAnB0d/vcd8PKnzly08yuKRN1NJ4ATjfZTHGWXaPnODo1Cxrly2gXot58JG9qNAnnw9RCCa1WKNwTmGtRVKhS4TMzyQAYwWThLQajiTWgGCtplhy+CHkwoBOknLX9zfz/cdKXHbRClauGMQ5SxQbECExjk7kaLV8Du4PGT80j9963RX0D/Wyc2+m+VOUN6MN2hP27TX0lXu4aF0fO/aFyJGQ/FTK/MUxYaFDkFPk/ZBqpc3Xdz1Ou5UQhh69pQJJLCSRT6upiJp5rHWIGEpKg9Pu9LrkJwhAACfiAiqTg/SoYfqLJWIDgTG0ZicIe8YQZRCEUiFHoxHz7ft3s+9gP5dcuIyhwSLNToqzAqbAkUMeYwd7edsrr6B3oJcn9xr8ObPvZmNRIBp273acGLWsWKF4+cuuILhXUwhili7q4d9++ADLz66QS1o0qzWajQ4A+dDvWqgl7uRIm4vo9RaQ5DS+KBrNBtPjY5hE7NMp+ykCeN+fGPWBD+h0ajziBQOXcusrryRFk1hL3tf8w+e/zmx1nLDIyTJXa4XnaQ6PzHB8rMp5qxdy1bqzwc+xaW/EiSO9vPnlz6Knr4cnd6f4XpYRRLqaV6CU8OQOw/iYZXhY02rDwX2WG669hIE+WL5AwGruvPd79PXVCQoGHQqiHLZbNhoDraqmx1vAu97wUmLrEFForLvtiw/LYxP/GK5fv97dcMMW9f73n6pTn0KEPvABz1prL71w7dmL3vS6DbZSRzodi+d7OAXWCSZ2WX2lun6b0UeC0Mday9Ydx5hpRiybv4TjR/t56dXrWLCkh0c2J+Rz+jR/75a5StixwzA5Zhgc0vghmBRS45iecoyNwfHjjlfeuBZx8JmvfYuhhY5QNRAvRYnL+oqpI+5YKGo6TtPqQJKk+L6oN7/pKnv4u+cPPHLfl67att37djcYGjiVG5Vzzlmtzr/4yg3/9mf/8rlCpQadthPfV8zMVpmcqhFFLbSXPTDToOsWO3ORFnKhT60dsWn7Pg7s3cftn9/HkSMtlizziZNuUeSye+QKmt27LZNjlqH5miAnmASKRejtzQKvAFMzwg83G15241reevOLmRwbptMoYhONNWBtJlAlhnazydh4hemZCqGf3WNqKpU/+rt/4rLnXXOnNeZy55ydwz4Xhj0RSXHug39777Y/WrhmXTI7FvteQfO1r2/iscd3EgYtglKF4eVtehcIzqZUJltZzS+CE8BalKfpG+qhUUsY25MwdeBCFg2v4jfeexG5fJljR1JyeY3olE2bRiiXV5Dzs7rOWKFYhJ4ecPapoSlJhN6y4/JLNN/fuI+P3/E1+gZPkC81Ec/QM69MbRymR0qkcT/W5LngwjW84uYrSdqO0oCfVo8f8H7rmrUf70TJu65+znO8+++/P1Wn0pBDCXEn0a5eRfLFgAd/uJNNP3qYwN+Pnz9EvlwhNW06jSiTvHFPCWaObnATUFoISgmFvi2MTuznrz+0mXZtlpXneHh5w913P8m3vr6ZIwe2sHCp4PlCqQClEjhzihtYB9aApx2VGjz4I8OGDWfxG2+8CdNcRKfh44zQaUZEnRo6GAf2IHYvmx56mO9//0kKJZ9WA+JEnOfpZtf/ON0FTitdnVgHxkKtVifMVSn0tigNpITlFB044igljgyD83vAQRqb7tvO1YAOLxDKQyGlBSm58g8Zn9nNX/3lNsaPjnHfPbvYumk7ntnM9i27efjBbZxxllAsZ+ZsOSXMuVRpHWgNjQY89Ijh0vUrWTi0gnbTBxSddoTyLH4hIii18cIanp6hXqtl97SQGifux7oC3umTHC/wcU5wFqwCpSzaMwQF8PIZKKUlq/KAoYVleublGR+tUJttIaLwul7lBYpcSTNvUQHtdZDRrYwfn+VDf97E2App5zuknWNIu05lejGLFgi1GUcSC57H6Uo62Vuw1qE96HSEgyMx2ssRtQqYKEG8FNGgA/CMRaxFWilgMCazIucUfuA7aOvJyUk1ZwGilEoQMVGUeKbbms580CLaoXRGUpTXDX7dat+kljD0WbpyiOWr5hMWfNLEohQogTD0KPYFzFtSoG+RYOwDxPEmOq1vIvoEYW+eMD/N9m3b2PTAQc5epcnlHEnqyDoTcsq93Bw9F5xzdCKf//ama1m2YA0z4x421jgnKF/QgSBelmId7pQFJIbKTC0AzJ49e2K6FMRZaxfg3F9cdd2N7+wZXOza9VSLgB9o/FDw8xrtK5QonO1G8e7LWeewKfT0FVmxaj5DC3txFrRWGUfwFfmSx8CyMuUFBVIewS/OUhgoEBZDmpHPuef1sXjZQio1y9JlQrEopMlclslcwtpu1de1jIlxw8S0z6+/5jp8t5CoFYDNOkdKCX7o4fnZ7wCdRqpLfUPu+Te9+s3AR40xi0Cc9jzv8vOf9dwH3vmhT/zaC9/4P/JxlBetlSQu5cFNm7FqnHK/oVVp4vkKHXhzAZNyXwGlsqaHTS1aK8K8z8xUE89TeJ7KOsE6c53aRB3l+3g5H6VzVGcLXHrJc/nN33kzQRCya6dhagrOWqVot6HTzq61xp28X5pkTRmthNlZw/KlJZx1PL5zH4Vi0mWpCqU9ksgjjXtYs/ZsAh2IMYFccf3N4cXPfcEVtbGjt0yOjmzS1tprb/njj77uwhdcF5843FZaaWmnbb7y9e8yOvYkfUMtvCChXW8TtxKctWhf4/uacm+uK+Fub0AgSSz1aou4k2KtQ2mF9jLLqYzWu66VY3oix7MufwHv/I1bMEYzOmoZOQonTljiWDhzpdDpQLvpKJQ92qZNrVqlr69EHFmUyoJkJxIWLyyxZeuTKF1HlMksRwSsYnKsybHjbc5YuRhP+dRmI7fiwpVx38Cino1fvm27AqIktkl12mgliB9qRkenOXDgKMVShOgE5rRsLK1aRGOqRdpOuw0JOckFkK7fdUlRp51Sr3TotBIyS1S4NGBmPGDDldfy9ne8AZMKhw9ZDh+BclkYHNQcPGDYscOxfKVm6Rkekalw91c38Y27dzAxNUku72FMxiLrDUex1M/wwAJaNbBp5p5KCaIS8sWIA/sOMnJkAu0rwEl12uootQkQKUCqU8f88jytg0Letpopq1ct4+U3Pp84HiKNc5jEdSs2hdKKJEqZGasyOVbDGIvqzgXm2qC2yxDBYYylXukwM9kk7XhMTxS4esN1vOUtr8HEwoGDjqOj4HXzUeA7VpwZUG0nfPXLW6h3TnDXZ+9jZM9DRI3j3HfPThrtGp6vsc5hjCMxQk+phzgSnM1cxqaADTGmn+tvfD6r15xJq54SlvK2NKB0dfyID6B7enqOb3/wWz0nDu67YPFZZ/mF8rBrNlI584xhZqptjp04SrEYkcSdUwlTHMpX6JxPqxkDEOY9RIQ4TmnUolMBzDpMCu2K48iTlhc+/8XceusraDcd+w86Tox1wQsY4yj3aIp9He77tzvZ8tBjPPrD/VTGn8CZHcTtEZwsoVaNOHvNItIkmx+Uy4oD+/cxOn6QQjHBYcH5NCp51qx9Fi94/lXUZ1KConL12b3qrg//gfnGv3zkU2EQ/L2q1WoznVbnXfd/+TMX/fnrLnmgNnMQL/BtJ3L4fpixMutwp3JjNxVlPm+MZWaqzvholXYrRmuVacBmTDGNoFPXjB3Jc8OLb+KNb7iJRs1w4CAZeJ2lOZM6SmWPfDnmzs98hv07vk3oP07c2YKf20NQTrEyQbv2LUaOTHHwwChhqE4y0XYnQrDZQNWCM5AaRRjkSSOHF3i23TzBh2551iMb7/rUJe1m863NZnNcdXUaKq13dZrRN6NmQ7SPFQSTGKJqhEkyM5+rYZ07bXIpIErRbiZMjNaozbaRblcmiRxRw2fsYMi1z34Rr33N9TQblv0H4MQ4+F2znwMfljrc8ZlPc2T/JvoWRAQ9dfL9UxSGQgoDIfneHNaN0m48wZ5dk1iXTYxSkzI1PYXnGWxXIs44bNItvZWgfayJ2xK3GhuV1o+tWvWisMsDcICxxiitpaC1Oq0GccSRoXK8QdxMuoEuG1LIqU5qNrzQ2ZiqVmkjWjBGaNcy8Nc973pe9pIXUKlY9uxzjI2D52URYw58rtTmrs/dxsiBTcyb3yLXB8WhAsXhEvmBHF6gEO3wcgoTP8nEieNUKk1KPcLU9ARTkycIchYRsEaImwYTdwNvV19aazwvLFhj1OLFbQM49ZQ2oHXGuewmoiA1ApLDGo9OzdKuJLjUofSp6c9cT8va7J+xELchaQVMHQ248dobeMmLn0NlxrB3H4xPZj7vbAa+WPbIldt86YufZWxsM4OLE7yiJdcXkOsNCYoezlissWgP/LyHDhs0aoeoVFv0DcDj2x4nSWbxA4eJHVHVkHQ0SI4kdd0WetYWdM6a7sT4aXuCXq5QsHMBaeWZy9i8ZYhms4FgsMZiTUJQEHJlH+muu2TAs8hrkqwzM3U05GUvuoFrnnclszOGffuFqWmHn03Ns4DX65Ert7jrC7czPrmd5Rfk6F/Ui00jKtMNkk5K2smeq3yFCjWabOLdrh3HDzWtVo0tDz9CsdQh6STEHUXUCRHpQ3sDnLliMdZkASvI5/8vzCe/iFI4a2fGDz+m1q892544GHP2ymXc9NJrefiRzQS6ydTUIZJ4DGdbgCNNHNqXTACxI02EdlUzdTTHK1/yMp77nMtOA89J8NY4evq6mr/js0xMbmfpasXQihzzl/agfaH5o4jGdBt1arkSHXjd1VpFY3YSJVW+8a+P0u4cJSi0idoaz1/MijNXkZoSF118IWvWrKRVixhaHvLkD7a5KIqmRCnuv//+pwxG3J++731q1+7Zxx759u0XrTr/4rOXnnOOrU5HatHC+Zx/3nlccuml7Nt7iJnZY4R5g3MGFais+emENIZW1acyWuJVN76C5z7nEirThr37hOkZh+dlxYzpgs/3tPnKFz7L5MzjLF4tzF9ZYGBhkepMk2MHp2lV29huh7mbe7tC6LbVrGZk7xQnju+i0FcDMcSRz/DwWt729reyds1a5g8P0m4m9A6HbmZqVv73O2627frUm0WkOteTm4sB7v3vf7+bmNzRrFUqL//Ld//6zPTMFAuXh0YpR5BThPmMl8/17x1ZqmnVYurTCfUpxezxAq++6RVcveFiZiZTdu+F6RmH72cA0sRS7vXI97T46l23M1XZwYrzAxafUyZX0Bw7MMXY0UoWVLtrNki2RyxaUJ6gfYWf04T5iFa0k6Awhp83KMkWLLTW5PKKfFHhBzC8JKAdx8nf/PFfqNrkkU3cfPMxZ62aiwNPnZQ4p0VUknTiVY9v3XPJmRdcrIK8Tqu1KZVEdZ7Yvo1maxQ/7BYkuQCbKJpVn+pYiTe8+lVcecU6piZTdu9TzFYys8cJ1lp653kUe7NoPz6xnZUX5xhcFtJpd5gaq5EmWYB1QNxOMZHJKG1XIM6B9hTa01hj8IIOOid4OZXl/Rhyfh+rV6+g1mwgkprJiRn5uz/9oHfkgb99rFiMbky2P9mA9//UBQnpLm29TQqL/+fwuhcOh4NLnInrzgtaKiw1UX6MKCHf20PUzlOfLHPL61/D5ZdfwNREyp69ilotC3ggGGPp6fUo9rX50udvY3R0G/PPhHnLA0QsUTNGe/pko1W00Jxp0al0UF7GP2xiCPI+QSEgaiSYxHSLLUG0ol3pkHY80qgXk/RY5ZdJZo+rmT0/TJKZnV8vwzvqyHTX6u3TDUc5bXtCRKlHXVz7XPPo9rLtjF9SXFiQsM+lQkdwiBBiTInW7DxueePruOzS85kaT9m953TwWcDLzL7Nl79wGydObGX4DEd5viJX8ok7STbantv+kEwDSTMmjdKMjaSG0lCRBecMk8aGuJWgfY14GuVlLmKiFGcTp/NiSGd1ZddGmd157x2mNfl6Efm7CGn/OPifJICT7oBIDZG748rUxvaJkfP9gr8kP39IsKGLWzlJ4wXc+sbXsv6itUyOp+zeIzTq4M2Bt45yj0eht82Xv/Bpxsa2Mn8FlIY1xf6QIOeRdNIure7W091Nj6SdEDcivNBj6IxB+pf2obSiXY9IohTlqZPgnbM444zyPdUYGVETmx/a2R479lYcH0TUJO5UrPtp4/GntQRAI3LIRPGn6keORZ3p6hVeaWkg6gz31ltfK+suWM34WBd88xS9tdZR7s0Km6988VNMjG1jaDkUBxXFeSFh0UNpIWompwTQpddKK+JmRJALWLB6PoW+PCbJNj86jYi4k2SuYR1KcH6pYFvjs/rEg1uS6cee/LCNojcisiPD5+THtf6LLEpqRIwgOGfP98PS3X92x8alF166ntFjiezeo2i1OGX2XfC9AzF3fvqfGTn4I5ZekKc4qMn1eYQFHy/MlFIbb2VDzK7ElRbSKEUc9C+elxGtbr9Be8LMiSrN6SaiBZ0LU4z1xrbsZPShx7+bttr/HZEtJy34J6zGPWUb7mcUgME5ufNOoxF5Yu3FF7YvvHI9x46mLgPvMm5vM4ZX6tH0DsZ86bOf5MCuTRTLbYxpo0MhXwzw/O6uX3e0NldUKS3EjZjp/VO41CJauu23U8uW3cGi9Qs52zg+4e3+wr2TI995+G1pq32NiGzBOQ/n5GcB//MIAMDddder4H3vU8ePHB45fnhUEuWZTjs9Oeg0xlIuQ09/zJduv419Ox+i3NtEhTFeKLQqLRozzcyvtHCyllXZPnD9eI3ZQ9OkcZr9rSsYlHQFZZ1fyqc2TdXhezepXZ+9+7O1w6PrRcknuuM91V2Fc7+qZWnlnHMisnbVuiu+946P3D2MDJjDezo6SYS+/tD1L8Z85XO3ya6t39bl3ibidcj1BPQt60V3iZQXevQOFwmLAdWJJq1Km+ZEg7STovys8Tl81iADywcwSTYm0bnAaF/p/fdtY989D+3oTFd/D7hXRHA/o7k/U+vySiltrTUXrFp3xX3v/OjX5/u5oaQyg/h+5N3xkfew/9AhBs7odY66055VYW9I7+LerIxWcrJbVOzN0RhvUp+sI1pOZgKTGIZWDTJvSS/O4oKeoq0dndA7v7wxPrF5z4eBD4qS1jNxXkD/Atc455xW2hubPjFyz4FHv3v9krPPGrBU1Bf/4i3tHRvv/G1bPVSzaef80qJB8Uthqj2RXE9OmNss69LbuJXQnGxkNLd7Yqy7m0yhL0fP4nmpSaze940fqW3/cs891cPjrxWROxBJ+CW0/kydGNGilHHWzgfeBPQAd4jSO7KSm5uCvt4PD61bs7J/9XKKwyVjO4mW0xouzjqaE43sPEBX+85arMXOX7tAklpFdt11/2jlwOgfAreLkmf8ANUve2RGiVJ2rk3WLam9jM2Iwbk+4A/6zl7+3jOve1aYH+xL02ZbZ0cEsu5tc6KeTT6766sqDExUb3jVnXvdxGN7/wF4vyg17v7Eqi6Ft//RTo3Jaa5kT3tBjYjpOs3FfrHwkcUb1l29YP1qRKk07UQeQHOyiU0NXi40DvTs3kNMbt35SNJo/h7wwC8b5H4VMeBpt+qeJhi5kydGRY6bOPl0Zf/RqdrI2CX5/t5yYbjPuiR1cTN2OvBde3pWH//B5ur0E3v/1MbJ20TJYRxe9z6W/+QfhUO6x2IXI/LJhVec7y55z+vd2lte5gYvOMeJp78IrJqbMD2DyvkP9fHk1DmCa3OD8x7LD87bDbz8tD0A7/+bE+RAAOS7QlE/JzN9Rj7/B0xvK+/h6IhXAAAAAElFTkSuQmCC"
const webAssets = {
  html: `<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><link rel="icon" type="image/png" href="${brandLogoDataUrl}" sizes="64x64"><title>ModCrafting · 贴图工作台</title><link rel="stylesheet" href="/view.css"></head><body><div id="root"></div><script type="module" src="/view.js"></script></body></html>`,
  js: view.outputFiles[0].text,
  css: (await readFile(path.join(root, 'packages/modcrafting-view/src/view.css'), 'utf8')).replace(/\r\n/g, '\n')
}

const bundle = await build({
  entryPoints: [path.join(plugin, 'src/texture-server.ts')],
  absWorkingDir: root, outfile: path.join(dist, 'texture-server.js'), bundle: true, platform: 'node', format: 'esm',
  target: 'node22', sourcemap: false, legalComments: 'eof', write: false, metafile: true,
  define: { __TEXTURE_VERSION__: JSON.stringify(version), __TEXTURE_ASSETS__: JSON.stringify(webAssets) }
})
const nodeBuiltins = new Set([...builtinModules, ...builtinModules.map((name) => `node:${name}`)])
for (const output of Object.values(bundle.metafile.outputs)) {
  if (output.imports.some((entry) => entry.external && !nodeBuiltins.has(entry.path))) throw new Error('Texture server bundle has a non-builtin external dependency')
}
const serverCode = bundle.outputFiles[0].contents
if (/[A-Za-z]:[\\/](?:Users|project_file)\b|\/home\/[^/]+\//.test(Buffer.from(serverCode).toString('utf8'))) throw new Error('Texture server bundle contains a personal absolute path')

await rm(outRoot, { recursive: true, force: true })
await mkdir(dist, { recursive: true })
await mkdir(path.join(outRoot, '.codex-plugin'), { recursive: true })
await mkdir(path.join(outRoot, 'assets'), { recursive: true })
await writeFile(path.join(dist, 'texture-server.js'), serverCode)
await copyFile(path.join(plugin, 'modcrafting.png'), path.join(outRoot, 'assets/modcrafting.png'))
await copyFile(path.join(plugin, 'LICENSE'), path.join(outRoot, 'LICENSE'))
await cp(path.join(plugin, 'editions/texture/skills'), path.join(outRoot, 'skills'), { recursive: true })
await writeFile(path.join(outRoot, '.mcp.json'), JSON.stringify({
  mcpServers: { 'modcrafting-texture': { command: 'node', args: ['./dist/texture-server.js'], cwd: '.', env: {} } }
}, null, 2) + '\n')
await writeFile(path.join(outRoot, '.codex-plugin/plugin.json'), JSON.stringify({
  name: 'modcrafting-texture',
  version,
  description: 'Standalone Minecraft mod texture workbench: native PNG editing and AI image-to-pixel, without build, game or other project writes.',
  author: { name: 'newstarbar', url: 'https://github.com/newstarbar' },
  homepage: 'https://github.com/newstarbar/ModCrafting',
  repository: 'https://github.com/newstarbar/ModCrafting',
  license: 'GPL-3.0',
  keywords: ['minecraft', 'texture', 'pixel-art', 'modding'],
  skills: './skills/',
  mcpServers: './.mcp.json',
  interface: {
    displayName: 'ModCrafting 贴图工作台',
    shortDescription: '只编辑 Minecraft 模组贴图的独立工作台。',
    longDescription: '打开已有 Fabric 模组工程，逐像素编辑原生 PNG 贴图或使用 AI 图生像素流水线；只写入贴图目录，不提供构建、游戏运行、配方、模型或物品绑定。',
    developerName: 'newstarbar', category: 'Developer Tools', capabilities: ['Read', 'Write', 'Interactive'],
    defaultPrompt: ['Edit textures in my Fabric mod without touching any other files.', 'Turn an AI-generated image into a clean pixel-art item texture.'],
    brandColor: '#5E8C31', composerIcon: './assets/modcrafting.png', logo: './assets/modcrafting.png', screenshots: []
  }
}, null, 2) + '\n')
await writeFile(path.join(outRoot, 'README.md'), '# ModCrafting 贴图工作台\n\n独立的 Minecraft 模组贴图编辑入口：只提供原生 PNG 贴图编辑、程序化合成与 AI 图生像素流水线。\n\n- MCP 工具：`mod_texture`（列出、读取、保存、合成 `synthesize`、提示词、导入、预览）和 `texture_workbench`（打开浏览器工作台）。\n- 只写入工程内的 `assets/<modid>/textures/` 贴图 PNG；不提供构建、启动游戏、修改配方/模型/物品定义或绑定物品的操作。\n- 浏览器工作台只有贴图页面，隐藏音频和物品绑定。\n')

const licenses = new Map()
for (const input of [...Object.keys(bundle.metafile.inputs), ...Object.keys(view.metafile.inputs)].filter((file) => file.replace(/\\/g, '/').includes('node_modules/'))) {
  let directory = path.dirname(path.resolve(root, input))
  while (directory !== root && path.dirname(directory) !== directory) {
    const metadata = path.join(directory, 'package.json')
    if (existsSync(metadata)) {
      const pkg = JSON.parse(await readFile(metadata, 'utf8'))
      if (pkg.name && pkg.version) {
        const license = ['LICENSE', 'LICENSE.md', 'LICENSE.txt', 'license'].map((name) => path.join(directory, name)).find(existsSync)
        if (!license) throw new Error(`Bundled package license missing: ${pkg.name}`)
        licenses.set(`${pkg.name}@${pkg.version}`, await readFile(license, 'utf8'))
        break
      }
    }
    directory = path.dirname(directory)
  }
}
await writeFile(path.join(outRoot, 'THIRD_PARTY_NOTICES.txt'), [...licenses].map(([name, license]) => `${name}\n${license}`).join('\n\n'))
await writeFile(path.join(outRoot, 'texture-edition.json'), JSON.stringify({
  name: 'modcrafting-texture', version, tools: ['mod_texture', 'texture_workbench'], viewer: 'texture-only',
  serverSha256: createHash('sha256').update(serverCode).digest('hex'),
  webBytes: { js: Buffer.byteLength(webAssets.js), css: Buffer.byteLength(webAssets.css) }
}, null, 2) + '\n')
console.log(`Built standalone texture workbench: ${path.relative(root, outRoot)}`)
